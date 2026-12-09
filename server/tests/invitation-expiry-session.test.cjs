const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')

const {
  assertTestDatabase
} = require('../dist/config/test-database.js')

const {
  createFixtureSession
} = require('./helpers/workspace-fixtures.cjs')

const BASE = 'http://localhost:5001/api'

async function request(method, path, account, data) {
  const headers = {}

  if (account) {
    headers.Authorization = 'Bearer ' + account.token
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

function accept(account, token) {
  return request(
    'POST',
    '/workspaces/invitations/accept',
    account,
    { token }
  )
}

async function invite(fixtures, admin, workspace, recipient) {
  const response = await fixtures.createInvitation(
    admin,
    workspace.id,
    recipient,
    'USER'
  )

  assert.equal(response.status, 201)
  assert.match(response.body.data.token, /^[a-f0-9]{64}$/)

  return response.body.data
}

async function expireTrackedInvitation(
  fixtures, invitation, workspace, admin, recipient
) {
  const config = parse(readFileSync('.env.test'))

  assert.equal(config.NODE_ENV, 'test')
  assert.equal(config.PORT, '5001')
  assertTestDatabase(config.DATABASE_URL)

  const db = new Client({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 5000
  })

  await db.connect()

  try {
    const identity = await db.query(
      'SELECT current_database() AS database, current_user AS username'
    )

    assert.equal(
      identity.rows[0].database,
      'clientflow_test_db'
    )

    assert.equal(
      identity.rows[0].username,
      'clientflow_test_app'
    )

    for (const account of [admin, recipient]) {
      assert.ok(
        account.email.endsWith(
          '-' + fixtures.runId + '@example.com'
        )
      )
    }

    const hash = createHash('sha256')
      .update(invitation.token)
      .digest('hex')

    await db.query('BEGIN')

    try {
      await db.query("SET LOCAL TIME ZONE 'UTC'")
      await db.query("SET LOCAL lock_timeout = '5s'")

      const result = await db.query(
        'UPDATE "WorkspaceInvitation" ' +
        'SET "createdAt" = $6, "expiresAt" = $7 ' +
        'WHERE id = $1 AND "workspaceId" = $2 ' +
        'AND "invitedById" = $3 AND email = $4 ' +
        'AND "tokenHash" = $5 AND status = \'PENDING\' ' +
        'RETURNING id',
        [
          invitation.id,
          workspace.id,
          admin.id,
          recipient.email,
          hash,
          new Date(Date.now() - 172801000).toISOString(),
          new Date(Date.now() - 1000).toISOString()
        ]
      )

      assert.equal(result.rowCount, 1)

      await db.query('COMMIT')
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }

    console.log('PASS: Exact tracked invitation expired safely')
  } finally {
    await db.end()
  }
}

test('Expired invitation cannot create membership', async () => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Expiry Test ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)

    const invitation = await invite(
      fixtures, admin, workspace, employee
    )

    await expireTrackedInvitation(
      fixtures, invitation, workspace, admin, employee
    )

    const expired = await accept(
      employee, invitation.token
    )

    assert.equal(
      expired.status,
      410,
      'Unexpected expiry response: ' +
        JSON.stringify(expired.body)
    )

    assert.equal(expired.body.code, 'INVITATION_EXPIRED')

    console.log('PASS: Expired invitation rejected')

    const access = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(access.status, 404)

    console.log('PASS: Expired invitation created no membership')

    const listed = await request(
      'GET',
      '/workspaces/' + workspace.id + '/invitations',
      admin
    )

    assert.equal(listed.status, 200)

    const record = listed.body.data.items.find(
      item => item.id === invitation.id
    )

    assert.ok(record)
    assert.equal(record.status, 'EXPIRED')

    console.log('PASS: Expired invitation state persisted')

    const replacement = await invite(
      fixtures, admin, workspace, employee
    )

    assert.notEqual(replacement.id, invitation.id)
    assert.notEqual(replacement.token, invitation.token)

    console.log('PASS: Fresh invitation issued after expiry')

    const replay = await accept(
      employee, invitation.token
    )

    assert.ok([400, 410].includes(replay.status))

    console.log('PASS: Old expired token remains unusable')

    const accepted = await accept(
      employee, replacement.token
    )

    assert.equal(accepted.status, 200)
    assert.equal(accepted.body.data.userId, employee.id)
    assert.equal(accepted.body.data.workspaceId, workspace.id)

    console.log('PASS: Replacement invitation accepted')

  } finally {
    await fixtures.cleanup()
  }
})

test('Revoked JWT cannot accept a valid invitation', async () => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Session Revocation ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)

    const invitation = await invite(
      fixtures, admin, workspace, employee
    )

    const newPassword = 'New-Test-' + randomUUID() + '!'

    const changed = await request(
      'PATCH',
      '/settings/password',
      employee,
      {
        currentPassword: employee.password,
        newPassword,
        confirmPassword: newPassword
      }
    )

    assert.equal(changed.status, 200)

    console.log('PASS: Password changed successfully')

    const revoked = await accept(
      employee, invitation.token
    )

    assert.equal(revoked.status, 401)

    console.log('PASS: Revoked JWT cannot accept invitation')

    const listed = await request(
      'GET',
      '/workspaces/' + workspace.id + '/invitations',
      admin
    )

    assert.equal(listed.status, 200)

    const record = listed.body.data.items.find(
      item => item.id === invitation.id
    )

    assert.ok(record)
    assert.equal(record.status, 'PENDING')

    console.log('PASS: Revoked session did not consume invitation')

    const login = await request(
      'POST',
      '/auth/login',
      null,
      {
        email: employee.email,
        password: newPassword
      }
    )

    assert.equal(login.status, 200)

    const token = login.body.data?.token ?? login.body.token

    assert.equal(typeof token, 'string')
    assert.notEqual(token, employee.token)

    const freshAccount = {
      ...employee,
      token
    }

    const before = await request(
      'GET',
      '/workspaces/' + workspace.id,
      freshAccount
    )

    assert.equal(before.status, 404)

    console.log('PASS: Revoked session created no membership')

    const accepted = await accept(
      freshAccount, invitation.token
    )

    assert.equal(accepted.status, 200)
    assert.equal(accepted.body.data.userId, employee.id)
    assert.equal(accepted.body.data.workspaceId, workspace.id)

    console.log('PASS: Fresh authenticated session accepted invitation')

    const access = await request(
      'GET',
      '/workspaces/' + workspace.id,
      freshAccount
    )

    assert.equal(access.status, 200)
    assert.equal(access.body.data.role, 'USER')

    console.log('PASS: New session membership verified')

  } finally {
    await fixtures.cleanup()
  }
})


test('Forced invitation update failure rolls back membership', async () => {
  const fixtures = await createFixtureSession()
  let db

  try {
    const config = parse(readFileSync('.env.test'))

    assert.equal(config.NODE_ENV, 'test')
    assert.equal(config.PORT, '5001')
    assertTestDatabase(config.DATABASE_URL)

    db = new Client({
      connectionString: config.DATABASE_URL,
      connectionTimeoutMillis: 5000
    })

    await db.connect()

    const identity = await db.query(
      'SELECT current_database() AS database, current_user AS username'
    )

    assert.equal(
      identity.rows[0].database,
      'clientflow_test_db'
    )

    assert.equal(
      identity.rows[0].username,
      'clientflow_test_app'
    )

    const constraints = await db.query(
      'SELECT pg_get_constraintdef(oid) AS definition ' +
      'FROM pg_constraint ' +
      'WHERE conrelid = \'"WorkspaceInvitation"\'::regclass ' +
      'AND contype = \'c\''
    )

    assert.ok(
      constraints.rows.some(row =>
        /"acceptedAt"\s*>=\s*"createdAt"/.test(row.definition)
      ),
      'Required acceptance timestamp constraint missing'
    )

    console.log('PASS: Database lifecycle constraint verified')

    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Rollback Test ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)

    const invitation = await invite(
      fixtures, admin, workspace, employee
    )

    for (const account of [admin, employee]) {
      assert.ok(
        account.email.endsWith(
          '-' + fixtures.runId + '@example.com'
        )
      )
    }

    const tokenHash = createHash('sha256')
      .update(invitation.token)
      .digest('hex')

    const scope = [
      invitation.id,
      workspace.id,
      admin.id,
      employee.email,
      tokenHash
    ]

    const filter =
      ' WHERE id = $1 AND "workspaceId" = $2 ' +
      'AND "invitedById" = $3 AND email = $4 ' +
      'AND "tokenHash" = $5 AND status = \'PENDING\''

    const originalRecord = await db.query(
      'SELECT "createdAt"::text AS created, ' +
      '"expiresAt"::text AS expires ' +
      'FROM "WorkspaceInvitation"' + filter,
      scope
    )

    assert.equal(originalRecord.rowCount, 1)

    const timestamps = originalRecord.rows[0]

    const modified = await db.query(
      'UPDATE "WorkspaceInvitation" ' +
      'SET "createdAt" = ' +
      '(CURRENT_TIMESTAMP AT TIME ZONE \'UTC\') + INTERVAL \'1 hour\', ' +
      '"expiresAt" = ' +
      '(CURRENT_TIMESTAMP AT TIME ZONE \'UTC\') + INTERVAL \'49 hours\'' +
      filter,
      scope
    )

    assert.equal(modified.rowCount, 1)

    console.log('PASS: Exact fixture prepared for controlled failure')

    try {
      const failed = await accept(
        employee, invitation.token
      )

      assert.equal(
        failed.status,
        500,
        'Expected controlled database constraint failure'
      )

      console.log('PASS: Controlled acceptance failure triggered')

      const membership = await db.query(
        'SELECT id FROM "WorkspaceMember" ' +
        'WHERE "workspaceId" = $1 AND "userId" = $2',
        [workspace.id, employee.id]
      )

      assert.equal(membership.rowCount, 0)

      console.log('PASS: Membership creation rolled back')

      const state = await db.query(
        'SELECT status, "acceptedById", "acceptedAt" ' +
        'FROM "WorkspaceInvitation" ' +
        'WHERE id = $1 AND "workspaceId" = $2',
        [invitation.id, workspace.id]
      )

      assert.equal(state.rowCount, 1)
      assert.equal(state.rows[0].status, 'PENDING')
      assert.equal(state.rows[0].acceptedById, null)
      assert.equal(state.rows[0].acceptedAt, null)

      console.log('PASS: Invitation state remained unchanged')

      const access = await request(
        'GET',
        '/workspaces/' + workspace.id,
        employee
      )

      assert.equal(access.status, 404)

      console.log('PASS: Failed transaction granted no access')

    } finally {
      const restored = await db.query(
        'UPDATE "WorkspaceInvitation" ' +
        'SET "createdAt" = $6::timestamp, ' +
        '"expiresAt" = $7::timestamp' + filter,
        [
          ...scope,
          timestamps.created,
          timestamps.expires
        ]
      )

      assert.equal(restored.rowCount, 1)

      console.log('PASS: Original fixture timestamps restored')
    }

    const retry = await accept(
      employee, invitation.token
    )

    assert.equal(retry.status, 200)
    assert.equal(retry.body.data.userId, employee.id)
    assert.equal(retry.body.data.workspaceId, workspace.id)

    console.log('PASS: Invitation accepted after failure recovery')

    const finalMembership = await db.query(
      'SELECT role FROM "WorkspaceMember" ' +
      'WHERE "workspaceId" = $1 AND "userId" = $2',
      [workspace.id, employee.id]
    )

    assert.equal(finalMembership.rowCount, 1)
    assert.equal(finalMembership.rows[0].role, 'USER')

    console.log('PASS: Exactly one valid membership persisted')

  } finally {
    try {
      if (db) await db.end()
    } finally {
      await fixtures.cleanup()
    }
  }
})
