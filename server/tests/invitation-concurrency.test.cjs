const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { setTimeout: sleep } = require('node:timers/promises')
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

async function openDatabase() {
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

    assert.equal(identity.rows[0].database, 'clientflow_test_db')
    assert.equal(identity.rows[0].username, 'clientflow_test_app')

    return db
  } catch (error) {
    await db.end()
    throw error
  }
}

async function invite(fixtures, sender, workspace, recipient) {
  const result = await fixtures.createInvitation(
    sender, workspace.id, recipient, 'USER'
  )

  assert.equal(result.status, 201)
  assert.match(result.body.data.token, /^[a-f0-9]{64}$/)

  return result.body.data
}

async function assertFinalState(
  db, workspace, employee, invitation, accepted
) {
  const members = await db.query(
    'SELECT role FROM "WorkspaceMember" ' +
    'WHERE "workspaceId" = $1 AND "userId" = $2',
    [workspace.id, employee.id]
  )

  const invitations = await db.query(
    'SELECT status, "acceptedById", "acceptedAt", "cancelledAt" ' +
    'FROM "WorkspaceInvitation" ' +
    'WHERE id = $1 AND "workspaceId" = $2',
    [invitation.id, workspace.id]
  )

  assert.equal(invitations.rowCount, 1)

  const record = invitations.rows[0]

  if (accepted) {
    assert.equal(members.rowCount, 1)
    assert.equal(members.rows[0].role, 'USER')
    assert.equal(record.status, 'ACCEPTED')
    assert.equal(record.acceptedById, employee.id)
    assert.ok(record.acceptedAt)
    assert.equal(record.cancelledAt, null)
  } else {
    assert.equal(members.rowCount, 0)
    assert.equal(record.status, 'CANCELLED')
    assert.equal(record.acceptedById, null)
    assert.equal(record.acceptedAt, null)
    assert.ok(record.cancelledAt)
  }
}

test('Concurrent administrator demotion and invitation acceptance', async () => {
  const fixtures = await createFixtureSession()
  let db

  try {
    db = await openDatabase()

    const owner = await fixtures.createUser('owner')
    const admin = await fixtures.createUser('second-admin')
    const employee = await fixtures.createUser('employee')

    const workspace = await fixtures.createWorkspace(
      owner, 'Demotion Race ' + fixtures.runId
    )

    for (const account of [owner, admin, employee]) {
      await fixtures.verifyEmail(account)
    }

    await fixtures.addMember(
      workspace.id, admin.id, 'SUB_ADMIN'
    )

    const members = await request(
      'GET',
      '/workspaces/' + workspace.id + '/members',
      owner
    )

    assert.equal(members.status, 200)

    const adminMember = members.body.data.items.find(
      item => item.userId === admin.id
    )

    assert.ok(adminMember)

    const rolePath =
      '/workspaces/' + workspace.id +
      '/members/' + adminMember.id + '/role'

    const promoted = await request(
      'PATCH', rolePath, owner, { role: 'ADMIN' }
    )

    assert.equal(promoted.status, 200)

    const invitation = await invite(
      fixtures, admin, workspace, employee
    )

    const [demotion, acceptance] = await Promise.all([
      request(
        'PATCH', rolePath, owner, { role: 'SUB_ADMIN' }
      ),
      accept(employee, invitation.token)
    ])

    assert.equal(demotion.status, 200)
    assert.ok([200, 400].includes(acceptance.status))

    const accepted = acceptance.status === 200

    await assertFinalState(
      db, workspace, employee, invitation, accepted
    )

    const role = await db.query(
      'SELECT role FROM "WorkspaceMember" ' +
      'WHERE "workspaceId" = $1 AND "userId" = $2',
      [workspace.id, admin.id]
    )

    assert.equal(role.rowCount, 1)
    assert.equal(role.rows[0].role, 'SUB_ADMIN')

    const replay = await accept(employee, invitation.token)

    assert.equal(replay.status, 400)

    console.log(
      'PASS: Demotion race produced consistent state; ' +
      (accepted ? 'acceptance first' : 'demotion first')
    )

    console.log('PASS: Demoted administrator role persisted')
    console.log('PASS: Invitation replay rejected')

  } finally {
    try {
      if (db) await db.end()
    } finally {
      await fixtures.cleanup()
    }
  }
})

test('Concurrent cancellation and invitation acceptance', async () => {
  const fixtures = await createFixtureSession()
  let db

  try {
    db = await openDatabase()

    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')

    const workspace = await fixtures.createWorkspace(
      admin, 'Cancellation Race ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)

    const invitation = await invite(
      fixtures, admin, workspace, employee
    )

    const [cancellation, acceptance] = await Promise.all([
      request(
        'DELETE',
        '/workspaces/' + workspace.id +
          '/invitations/' + invitation.id,
        admin
      ),
      accept(employee, invitation.token)
    ])

    const accepted = acceptance.status === 200

    if (accepted) {
      assert.equal(cancellation.status, 409)
    } else {
      assert.equal(acceptance.status, 400)
      assert.equal(cancellation.status, 200)
    }

    await assertFinalState(
      db, workspace, employee, invitation, accepted
    )

    const replay = await accept(employee, invitation.token)

    assert.equal(replay.status, 400)

    console.log(
      'PASS: Cancellation race produced consistent state; ' +
      (accepted ? 'acceptance first' : 'cancellation first')
    )

    console.log('PASS: No duplicate or incomplete membership')
    console.log('PASS: Invitation replay rejected')

  } finally {
    try {
      if (db) await db.end()
    } finally {
      await fixtures.cleanup()
    }
  }
})

test('In-flight acceptance rechecks revoked JWT session', async () => {
  const fixtures = await createFixtureSession()

  let db
  let locked = false
  let pending

  try {
    db = await openDatabase()

    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')

    const workspace = await fixtures.createWorkspace(
      admin, 'Session Race ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)

    const invitation = await invite(
      fixtures, admin, workspace, employee
    )

    assert.ok(
      admin.email.endsWith(
        '-' + fixtures.runId + '@example.com'
      )
    )

    await db.query('BEGIN')
    locked = true

    await db.query("SET LOCAL lock_timeout = '3s'")

    const lock = await db.query(
      'SELECT w.id FROM "Workspace" w ' +
      'JOIN "WorkspaceMember" m ON m."workspaceId" = w.id ' +
      'WHERE w.id = $1 AND m."userId" = $2 ' +
      'AND m.role = \'ADMIN\' FOR UPDATE OF w',
      [workspace.id, admin.id]
    )

    assert.equal(lock.rowCount, 1)

    console.log('PASS: Exact fixture workspace locked')

    const backend = await db.query(
      'SELECT pg_backend_pid() AS pid'
    )

    const blockerPid = backend.rows[0].pid

    pending = accept(employee, invitation.token).then(
      value => ({ value }),
      error => ({ error })
    )

    let observed = false
    const deadline = Date.now() + 3000

    while (Date.now() < deadline) {
      const waiting = await db.query(
        'SELECT pid FROM pg_stat_activity ' +
        'WHERE datname = current_database() ' +
        'AND usename = current_user ' +
        'AND $1 = ANY(pg_blocking_pids(pid)) ' +
        'AND query ILIKE \'%Workspace%\' ' +
        'AND query ILIKE \'%FOR UPDATE%\'',
        [blockerPid]
      )

      if (waiting.rowCount > 0) {
        observed = true
        break
      }

      await sleep(50)
    }

    assert.ok(
      observed,
      'Acceptance request was not observed waiting for workspace lock'
    )

    console.log('PASS: Acceptance passed authentication and is waiting')

    const newPassword = 'Race-Test-' + randomUUID() + '!'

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

    console.log('PASS: Session revoked while acceptance was in flight')

    await db.query('COMMIT')
    locked = false

    const outcome = await pending

    if (outcome.error) throw outcome.error

    assert.equal(outcome.value.status, 401)
    assert.equal(outcome.value.body.code, 'SESSION_EXPIRED')

    console.log('PASS: Transaction-level JWT recheck rejected stale session')

    const members = await db.query(
      'SELECT id FROM "WorkspaceMember" ' +
      'WHERE "workspaceId" = $1 AND "userId" = $2',
      [workspace.id, employee.id]
    )

    assert.equal(members.rowCount, 0)

    const state = await db.query(
      'SELECT status, "acceptedById" FROM "WorkspaceInvitation" ' +
      'WHERE id = $1 AND "workspaceId" = $2',
      [invitation.id, workspace.id]
    )

    assert.equal(state.rowCount, 1)
    assert.equal(state.rows[0].status, 'PENDING')
    assert.equal(state.rows[0].acceptedById, null)

    console.log('PASS: Stale session created no membership')
    console.log('PASS: Invitation remained available')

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

    const fresh = await accept(
      { ...employee, token },
      invitation.token
    )

    assert.equal(fresh.status, 200)

    await assertFinalState(
      db, workspace, employee, invitation, true
    )

    console.log('PASS: Fresh session successfully joined workspace')

  } finally {
    try {
      if (db && locked) {
        await db.query('ROLLBACK')
      }
    } finally {
      try {
        if (pending) await pending
      } finally {
        try {
          if (db) await db.end()
        } finally {
          await fixtures.cleanup()
        }
      }
    }
  }
})
