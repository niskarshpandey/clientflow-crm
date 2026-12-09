const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { createHash } = require('node:crypto')

const config = parse(readFileSync('.env.test'))

assert.equal(config.NODE_ENV, 'test')
assert.equal(config.PORT, '5001')

const {
  assertTestDatabase
} = require('../dist/config/test-database.js')

assertTestDatabase(config.DATABASE_URL)

Object.assign(process.env, config)

const {
  createAndDeliverInvitation
} = require('../dist/modules/workspaces/invitation-delivery.service.js')

const {
  prisma
} = require('../dist/config/prisma.js')

const {
  createFixtureSession
} = require('./helpers/workspace-fixtures.cjs')

const BASE = 'http://localhost:5001/api'

async function request(method, path, account, data) {
  const headers = {
    Authorization: 'Bearer ' + account.token
  }

  if (data !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: data === undefined
      ? undefined
      : JSON.stringify(data),
    signal: AbortSignal.timeout(15000)
  })

  return {
    status: response.status,
    body: await response.json()
  }
}

async function openDatabase() {
  const db = new Client({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 5000
  })

  await db.connect()

  try {
    const identity = await db.query(
      'SELECT current_database() AS database, current_user AS username'
    )

    assert.equal(identity.rows[0].database, 'clientflow_test_db')
    assert.equal(identity.rows[0].username, 'clientflow_test_app')

    return db
  } catch (error) {
    await db.end()
    throw error
  }
}

function extractToken(message) {
  const line = message.text
    .split('\n')
    .find(value =>
      value.startsWith(config.CLIENT_URL) &&
      value.includes('/accept-invitation#')
    )

  assert.ok(line, 'Invitation link missing')

  const url = new URL(line)

  assert.equal(url.origin, new URL(config.CLIENT_URL).origin)
  assert.equal(url.pathname, '/accept-invitation')
  assert.equal(url.search, '')

  const token = new URLSearchParams(
    url.hash.slice(1)
  ).get('token')

  assert.match(token, /^[a-f0-9]{64}$/)

  return token
}

async function prepare(fixtures) {
  const admin = await fixtures.createUser('admin')
  const employee = await fixtures.createUser('employee')

  const workspace = await fixtures.createWorkspace(
    admin,
    'Delivery Integration ' + fixtures.runId
  )

  await fixtures.verifyEmail(admin)
  await fixtures.verifyEmail(employee)

  // Register the expected invitation with the guarded
  // fixture helper, then cancel this initial invitation.
  // Subsequent delivery tests use the same tracked scope.

  const initial = await fixtures.createInvitation(
    admin,
    workspace.id,
    employee,
    'USER'
  )

  assert.equal(initial.status, 201)

  const cancelled = await request(
    'DELETE',
    '/workspaces/' + workspace.id +
      '/invitations/' + initial.body.data.id,
    admin
  )

  assert.equal(cancelled.status, 200)

  return {
    admin,
    employee,
    workspace,
    input: {
      email: employee.email,
      role: 'USER'
    }
  }
}

test('Mock SMTP delivers a usable secure invitation', async () => {
  const fixtures = await createFixtureSession()
  let db

  try {
    db = await openDatabase()

    const {
      admin, employee, workspace, input
    } = await prepare(fixtures)

    const messages = []

    const result = await createAndDeliverInvitation(
      admin.id,
      workspace.id,
      input,
      async message => {
        messages.push(message)
      }
    )

    assert.equal(result.status, 'SENT')
    assert.equal(messages.length, 1)
    assert.equal(messages[0].to, employee.email)

    console.log('PASS: Mock SMTP received exactly one email')

    const token = extractToken(messages[0])

    assert.ok(!JSON.stringify(result).includes(token))
    assert.ok(!Object.hasOwn(result.data, 'tokenHash'))

    console.log('PASS: Delivery result exposes no secret token')

    const stored = await db.query(
      'SELECT "tokenHash", status FROM "WorkspaceInvitation" ' +
      'WHERE id = $1 AND "workspaceId" = $2',
      [result.data.id, workspace.id]
    )

    assert.equal(stored.rowCount, 1)

    assert.equal(
      stored.rows[0].tokenHash,
      createHash('sha256').update(token).digest('hex')
    )

    assert.equal(stored.rows[0].status, 'PENDING')

    console.log('PASS: Database contains only hashed invitation token')

    const duplicate = await createAndDeliverInvitation(
      admin.id,
      workspace.id,
      input,
      async message => {
        messages.push(message)
      }
    )

    assert.equal(duplicate.status, 'ALREADY_INVITED')
    assert.equal(messages.length, 1)

    console.log('PASS: Duplicate invitation sends no additional email')

    const accepted = await request(
      'POST',
      '/workspaces/invitations/accept',
      employee,
      { token }
    )

    assert.equal(accepted.status, 200)
    assert.equal(accepted.body.data.workspaceId, workspace.id)
    assert.equal(accepted.body.data.userId, employee.id)

    console.log('PASS: Email token successfully creates membership')

    const access = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(access.status, 200)
    assert.equal(access.body.data.role, 'USER')

    console.log('PASS: Correct workspace role assigned')

    const existing = await createAndDeliverInvitation(
      admin.id,
      workspace.id,
      input,
      async message => {
        messages.push(message)
      }
    )

    assert.equal(existing.status, 'ALREADY_MEMBER')
    assert.equal(messages.length, 1)

    console.log('PASS: Existing member cannot receive duplicate invitation')

    const forbidden = await createAndDeliverInvitation(
      employee.id,
      workspace.id,
      input,
      async message => {
        messages.push(message)
      }
    )

    assert.equal(forbidden.status, 'FORBIDDEN')
    assert.equal(messages.length, 1)

    console.log('PASS: Unauthorized member cannot send invitations')

  } finally {
    try {
      if (db) await db.end()
    } finally {
      await fixtures.cleanup()
    }
  }
})

test('SMTP failure supports safe cancellation and replacement', async () => {
  const fixtures = await createFixtureSession()
  let db

  try {
    db = await openDatabase()

    const {
      admin, employee, workspace, input
    } = await prepare(fixtures)

    let failedToken

    const failed = await createAndDeliverInvitation(
      admin.id,
      workspace.id,
      input,
      async message => {
        failedToken = extractToken(message)
        throw new Error('Simulated SMTP failure')
      }
    )

    assert.equal(failed.status, 'DELIVERY_FAILED')
    assert.ok(failedToken)
    assert.ok(!JSON.stringify(failed).includes(failedToken))

    console.log('PASS: SMTP failure handled without exposing token')

    const stored = await db.query(
      'SELECT status FROM "WorkspaceInvitation" ' +
      'WHERE id = $1 AND "workspaceId" = $2',
      [failed.data.id, workspace.id]
    )

    assert.equal(stored.rowCount, 1)
    assert.equal(stored.rows[0].status, 'PENDING')

    console.log('PASS: Failed delivery remains recoverable')

    const before = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(before.status, 404)

    console.log('PASS: Failed delivery grants no workspace access')

    const cancelled = await request(
      'DELETE',
      '/workspaces/' + workspace.id +
        '/invitations/' + failed.data.id,
      admin
    )

    assert.equal(cancelled.status, 200)

    const old = await request(
      'POST',
      '/workspaces/invitations/accept',
      employee,
      { token: failedToken }
    )

    assert.equal(old.status, 400)

    console.log('PASS: Cancelled delivery token rejected')

    const messages = []

    const replacement = await createAndDeliverInvitation(
      admin.id,
      workspace.id,
      input,
      async message => {
        messages.push(message)
      }
    )

    assert.equal(replacement.status, 'SENT')
    assert.equal(messages.length, 1)
    assert.notEqual(replacement.data.id, failed.data.id)

    const freshToken = extractToken(messages[0])

    assert.notEqual(freshToken, failedToken)

    const accepted = await request(
      'POST',
      '/workspaces/invitations/accept',
      employee,
      { token: freshToken }
    )

    assert.equal(accepted.status, 200)

    console.log('PASS: Replacement invitation successfully accepted')

    const members = await db.query(
      'SELECT role FROM "WorkspaceMember" ' +
      'WHERE "workspaceId" = $1 AND "userId" = $2',
      [workspace.id, employee.id]
    )

    assert.equal(members.rowCount, 1)
    assert.equal(members.rows[0].role, 'USER')

    console.log('PASS: Exactly one valid membership exists')

  } finally {
    try {
      if (db) await db.end()
    } finally {
      await fixtures.cleanup()
    }
  }
})

test.after(async () => {
  await prisma.$disconnect()
})
