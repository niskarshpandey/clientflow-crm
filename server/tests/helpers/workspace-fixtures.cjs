const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { parse } = require('dotenv')
const { Client } = require('pg')

const {
  assertTestDatabase
} = require('../../dist/config/test-database.js')

const BASE = 'http://localhost:5001/api'

async function openTestDatabase() {
  const env = parse(
    readFileSync(resolve(__dirname, '../../.env.test'))
  )

  assert.equal(env.NODE_ENV, 'test')
  assert.equal(env.PORT, '5001')

  assertTestDatabase(env.DATABASE_URL)

  const response = await fetch(`${BASE}/health`, {
    signal: AbortSignal.timeout(5000)
  })

  assert.equal(response.status, 200)

  const health = await response.json()

  assert.equal(health.success, true)
  assert.equal(health.environment, 'test')

  const db = new Client({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 5000
  })

  await db.connect()

  try {
    const identity = await db.query(`
      SELECT current_database() AS database,
             current_user AS username
    `)

    assert.equal(
      identity.rows[0].database,
      'clientflow_test_db'
    )

    assert.equal(
      identity.rows[0].username,
      'clientflow_test_app'
    )

    return db
  } catch (error) {
    await db.end()
    throw error
  }
}

async function apiRequest(method, path, token, data) {
  const headers = {}

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  if (data !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${BASE}${path}`, {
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

async function createFixtureSession() {
  const db = await openTestDatabase()
  const runId = randomUUID()

  const emails = new Set()
  const workspaceIds = new Set()
  const expectedWorkspaces = new Map()
  const userIds = new Set()

  let closed = false
  let cleanupFailure = null
  let cleanupCompleted = false

  function ensureOpen() {
    assert.equal(closed, false)
  }

  async function createUser(label, name = `Fixture ${label}`) {
    ensureOpen()

    assert.match(label, /^[a-z0-9-]{1,30}$/)

    const email =
      `fixture-${label}-${runId}@example.com`

    const password = `Test-${randomUUID()}!`

    emails.add(email)

    const registration = await apiRequest(
      'POST',
      '/auth/register',
      null,
      {
        name,
        email,
        password
      }
    )

    assert.equal(registration.status, 201)

    const id = registration.body.data.id

    assert.equal(typeof id, 'string')
    userIds.add(id)

    const login = await apiRequest(
      'POST',
      '/auth/login',
      null,
      { email, password }
    )

    assert.equal(login.status, 200)

    return {
      id,
      email,
      password,
      token: login.body.data.token
    }
  }

  function expectWorkspace(user, name) {
    ensureOpen()
    assert(userIds.has(user.id))
    assert.equal(typeof name, 'string')
    assert(name.trim().length >= 2)
    assert(!expectedWorkspaces.has(name))

    expectedWorkspaces.set(name, user.id)
  }

  async function trackWorkspace(user, workspaceId, name) {
    ensureOpen()

    assert(userIds.has(user.id))
    assert.equal(expectedWorkspaces.get(name), user.id)
    assert.equal(typeof workspaceId, 'string')

    const result = await db.query(`
      SELECT w.id
      FROM "Workspace" w
      JOIN "WorkspaceMember" m
        ON m."workspaceId" = w.id
      WHERE w.id = $1
        AND w.name = $2
        AND m."userId" = $3
        AND m.role = 'ADMIN'
    `, [workspaceId, name, user.id])

    assert.equal(
      result.rowCount,
      1,
      'Workspace tracking ownership verification failed'
    )

    workspaceIds.add(workspaceId)
    expectedWorkspaces.delete(name)
  }

  async function createWorkspace(user, name) {
    ensureOpen()

    assert(userIds.has(user.id))

    expectWorkspace(user, name)

    const result = await apiRequest(
      'POST',
      '/workspaces',
      user.token,
      { name }
    )

    assert.equal(result.status, 201)

    const workspace = result.body.data

    await trackWorkspace(user, workspace.id, name)

    return workspace
  }

  async function addMember(workspaceId, userId, role) {
    ensureOpen()

    assert(workspaceIds.has(workspaceId))
    assert(userIds.has(userId))
    assert(['SUB_ADMIN', 'USER'].includes(role))

    const id = randomUUID()

    await db.query(`
      INSERT INTO "WorkspaceMember"
        (id, "workspaceId", "userId", role,
         "createdAt", "updatedAt")
      VALUES (
        $1, $2, $3, $4,
        NOW() AT TIME ZONE 'UTC',
        NOW() AT TIME ZONE 'UTC'
      )
    `, [id, workspaceId, userId, role])

    return id
  }

  async function issueVerificationToken(account) {
    ensureOpen()

    assert(userIds.has(account.id))
    assert(emails.has(account.email))

    const {
      generateVerificationToken
    } = require(
      '../../dist/modules/auth/email-verification-token.js'
    )

    const generated = generateVerificationToken()

    const result = await db.query(`
      INSERT INTO "EmailVerificationToken"
        (id, "userId", email, "tokenHash",
         "createdAt", "expiresAt")
      SELECT $1, id, email, $4, $5, $6
      FROM "User"
      WHERE id = $2
        AND email = $3
        AND "emailVerifiedAt" IS NULL
      RETURNING id
    `, [
      randomUUID(),
      account.id,
      account.email,
      generated.tokenHash,
      generated.createdAt.toISOString(),
      generated.expiresAt.toISOString()
    ])

    assert.equal(result.rowCount, 1)

    return generated.token
  }

  async function expireVerificationToken(account) {
    ensureOpen()

    assert(userIds.has(account.id))
    assert(emails.has(account.email))

    const now = Date.now()

    const result = await db.query(`
      UPDATE "EmailVerificationToken"
      SET "createdAt" = $3,
          "expiresAt" = $4
      WHERE "userId" = $1
        AND email = $2
    `, [
      account.id,
      account.email,
      new Date(now - 86401000).toISOString(),
      new Date(now - 1000).toISOString()
    ])

    assert.equal(result.rowCount, 1)
  }

  async function cleanup() {
    if (cleanupFailure) throw cleanupFailure
    if (cleanupCompleted) return

    assert.equal(
      closed,
      false,
      'Fixture cleanup already in progress'
    )

    closed = true

    try {
      await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE')

      await db.query("SET LOCAL lock_timeout = '5s'")
      await db.query("SET LOCAL statement_timeout = '15s'")

      const users = await db.query(`
        SELECT id FROM "User"
        WHERE email = ANY($1::text[])
      `, [[...emails]])

      const ids = users.rows.map(row => row.id)

      const personal = await db.query(`
        SELECT id FROM "Workspace"
        WHERE slug = ANY($1::text[])
      `, [ids.map(id => `personal-${id}`)])

      const recovered = []

      for (const [name, ownerId] of expectedWorkspaces) {
        const result = await db.query(`
          SELECT w.id
          FROM "Workspace" w
          JOIN "WorkspaceMember" m
            ON m."workspaceId" = w.id
          WHERE w.name = $1
            AND m."userId" = $2
            AND m.role = 'ADMIN'
        `, [name, ownerId])

        assert(
          result.rowCount <= 1,
          'Ambiguous workspace recovery; cleanup aborted'
        )

        recovered.push(...result.rows.map(row => row.id))
      }

      const workspaces = [
        ...new Set([
          ...workspaceIds,
          ...personal.rows.map(row => row.id),
          ...recovered
        ])
      ]

      const unexpectedMemberships = await db.query(`
        SELECT id
        FROM "WorkspaceMember"
        WHERE "userId" = ANY($1::text[])
          AND NOT ("workspaceId" = ANY($2::text[]))
        LIMIT 1
      `, [ids, workspaces])

      assert.equal(
        unexpectedMemberships.rowCount,
        0,
        'Untracked workspace membership; cleanup aborted'
      )

      // Never delete a workspace unless its admin belongs
      // to this exact fixture session.
      const ownership = await db.query(`
        SELECT w.id
        FROM "Workspace" w
        WHERE w.id = ANY($1::text[])
          AND NOT EXISTS (
            SELECT 1
            FROM "WorkspaceMember" m
            WHERE m."workspaceId" = w.id
              AND m."userId" = ANY($2::text[])
              AND m.role = 'ADMIN'
          )
      `, [workspaces, ids])

      assert.equal(
        ownership.rowCount,
        0,
        'Unverified workspace ownership; cleanup aborted'
      )

      const unexpected = await db.query(`
        SELECT COUNT(*)::int AS total
        FROM "WorkspaceMember"
        WHERE "workspaceId" = ANY($1::text[])
          AND NOT ("userId" = ANY($2::text[]))
      `, [workspaces, ids])

      assert.equal(
        unexpected.rows[0].total,
        0,
        'Unexpected workspace members; cleanup aborted'
      )

      // This helper only manages empty team fixtures.
      // Never delete CRM business records automatically.

      for (const table of [
        'Task', 'Project', 'Client', 'Lead'
      ]) {
        const records = await db.query(`
          SELECT COUNT(*)::int AS total
          FROM "${table}"
          WHERE "workspaceId" = ANY($1::text[])
             OR "ownerId" = ANY($2::text[])
        `, [workspaces, ids])

        assert.equal(
          records.rows[0].total,
          0,
          `Unexpected ${table} records; cleanup aborted`
        )
      }

      const unexpectedInvitations = await db.query(`
        SELECT id
        FROM "WorkspaceInvitation"
        WHERE "workspaceId" = ANY($1::text[])
        LIMIT 1
      `, [workspaces])

      assert.equal(
        unexpectedInvitations.rowCount,
        0,
        'Unexpected invitations detected; cleanup aborted'
      )

      await db.query(`
        DELETE FROM "WorkspaceMember"
        WHERE "workspaceId" = ANY($1::text[])
      `, [workspaces])

      await db.query(`
        DELETE FROM "Workspace"
        WHERE id = ANY($1::text[])
      `, [workspaces])

      await db.query(`
        DELETE FROM "BusinessProfile"
        WHERE "userId" = ANY($1::text[])
      `, [ids])

      await db.query(`
        DELETE FROM "User"
        WHERE id = ANY($1::text[])
          AND email = ANY($2::text[])
      `, [ids, [...emails]])

      const remaining = await db.query(`
        SELECT COUNT(*)::int AS total
        FROM "User"
        WHERE email = ANY($1::text[])
      `, [[...emails]])

      assert.equal(remaining.rows[0].total, 0)

      const remainingWorkspaces = await db.query(`
        SELECT COUNT(*)::int AS total
        FROM "Workspace"
        WHERE id = ANY($1::text[])
      `, [workspaces])

      assert.equal(
        remainingWorkspaces.rows[0].total,
        0
      )

      await db.query('COMMIT')
      cleanupCompleted = true

      console.log('PASS: Fixture session cleaned')
    } catch (error) {
      cleanupFailure = error

      try {
        await db.query('ROLLBACK')
      } catch (rollbackError) {
        cleanupFailure = new AggregateError(
          [error, rollbackError],
          'Fixture cleanup and rollback failed'
        )
      }

      throw cleanupFailure
    } finally {
      try {
        await db.end()
      } catch (closeError) {
        cleanupFailure = cleanupFailure
          ? new AggregateError(
              [cleanupFailure, closeError],
              'Fixture cleanup and connection close failed'
            )
          : closeError

        throw cleanupFailure
      }
    }
  }

  return {
    runId,
    createUser,
    createWorkspace,
    expectWorkspace,
    trackWorkspace,
    addMember,
    issueVerificationToken,
    expireVerificationToken,
    cleanup
  }
}

module.exports = {
  createFixtureSession
}
