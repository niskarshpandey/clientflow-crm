const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')

const {
  assertTestDatabase
} = require('../dist/config/test-database.js')

const BASE = 'http://localhost:5001/api'

async function request(method, path, token, body) {
  const headers = {}

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined
      ? undefined
      : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })

  return {
    status: response.status,
    body: await response.json()
  }
}

function expectStatus(result, status) {
  assert.equal(
    result.status,
    status,
    JSON.stringify(result.body)
  )

  assert.equal(result.body.success, status < 400)
}

test('Workspace team authorization and isolation', async () => {
  const env = parse(readFileSync('.env.test'))

  assert.equal(env.NODE_ENV, 'test')
  assertTestDatabase(env.DATABASE_URL)

  const health = await request('GET', '/health')
  expectStatus(health, 200)
  assert.equal(health.body.environment, 'test')

  const db = new Client({
    connectionString: env.DATABASE_URL
  })

  await db.connect()

  const runId = randomUUID()

  const emails = ['admin', 'subadmin', 'user', 'outsider']
    .map(role => `team-${role}-${runId}@example.com`)

  const password = 'TeamTest!2026Secure'

  async function createUser(index) {
    const email = emails[index]

    const registration = await request(
      'POST', '/auth/register', null,
      {
        name: `Team Test User ${index}`,
        email,
        password
      }
    )

    expectStatus(registration, 201)

    const login = await request(
      'POST', '/auth/login', null,
      { email, password }
    )

    expectStatus(login, 200)

    return {
      id: registration.body.data.id,
      token: login.body.data.token
    }
  }

  let safeDatabase = false

  try {
    const identity = await db.query(
      'SELECT current_database() AS db, current_user AS username'
    )

    assert.equal(
      identity.rows[0].db,
      'clientflow_test_db'
    )

    assert.equal(
      identity.rows[0].username,
      'clientflow_test_app'
    )

    safeDatabase = true

    const admin = await createUser(0)
    const subadmin = await createUser(1)
    const user = await createUser(2)
    const outsider = await createUser(3)

    const created = await request(
      'POST',
      '/workspaces',
      admin.token,
      { name: 'Team Authorization Workspace' }
    )

    expectStatus(created, 201)

    const workspace = created.body.data
    const path = `/workspaces/${workspace.id}`

    for (const member of [
      { id: subadmin.id, role: 'SUB_ADMIN' },
      { id: user.id, role: 'USER' }
    ]) {
      await db.query(
        `INSERT INTO "WorkspaceMember"
          (id, "workspaceId", "userId", role,
           "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, NOW(), NOW())`,
        [
          randomUUID(),
          workspace.id,
          member.id,
          member.role
        ]
      )
    }

    console.log('PASS: Test team created')

    // Authentication

    expectStatus(
      await request('GET', `${path}/members`),
      401
    )

    // Workspace access

    for (const member of [admin, subadmin, user]) {
      expectStatus(
        await request('GET', path, member.token),
        200
      )
    }

    expectStatus(
      await request('GET', path, outsider.token),
      404
    )

    console.log('PASS: Workspace membership isolation')

    // Member listing

    for (const member of [admin, subadmin]) {
      const result = await request(
        'GET', `${path}/members`, member.token
      )

      expectStatus(result, 200)

      assert.equal(result.body.data.pagination.total, 3)

      assert.deepEqual(
        result.body.data.items.map(item => item.userId).sort(),
        [admin.id, subadmin.id, user.id].sort()
      )

      for (const item of result.body.data.items) {
        assert.deepEqual(
          Object.keys(item.user).sort(),
          ['email', 'id', 'name']
        )
      }
    }

    expectStatus(
      await request('GET', `${path}/members`, user.token),
      403
    )

    expectStatus(
      await request('GET', `${path}/members`, outsider.token),
      404
    )

    console.log('PASS: Member listing permissions')

    // Pagination

    const paginated = await request(
      'GET',
      `${path}/members?page=1&limit=1`,
      admin.token
    )

    expectStatus(paginated, 200)
    assert.equal(paginated.body.data.items.length, 1)
    assert.equal(paginated.body.data.pagination.total, 3)
    assert.equal(paginated.body.data.pagination.totalPages, 3)

    for (const query of [
      'page=0',
      'limit=0',
      'limit=101',
      'page=abc',
      'unknown=true'
    ]) {
      expectStatus(
        await request(
          'GET', `${path}/members?${query}`, admin.token
        ),
        400
      )
    }

    console.log('PASS: Pagination and validation')

    // Rename authorization

    for (const member of [subadmin, user]) {
      expectStatus(
        await request(
          'PATCH', path, member.token,
          { name: 'Unauthorized Rename' }
        ),
        403
      )
    }

    expectStatus(
      await request(
        'PATCH', path, outsider.token,
        { name: 'Unauthorized Rename' }
      ),
      404
    )

    const unchanged = await request(
      'GET', path, admin.token
    )

    expectStatus(unchanged, 200)
    assert.equal(unchanged.body.data.name, workspace.name)

    for (const payload of [
      {},
      { name: '' },
      { name: ' ' },
      { name: 'a'.repeat(101) },
      { name: 'Valid Name', role: 'ADMIN' }
    ]) {
      expectStatus(
        await request('PATCH', path, admin.token, payload),
        400
      )
    }

    const renamed = await request(
      'PATCH', path, admin.token,
      { name: '  Updated Team Workspace  ' }
    )

    expectStatus(renamed, 200)

    assert.equal(
      renamed.body.data.name,
      'Updated Team Workspace'
    )

    assert.equal(renamed.body.data.id, workspace.id)
    assert.equal(renamed.body.data.slug, workspace.slug)

    const persisted = await request(
      'GET', path, admin.token
    )

    expectStatus(persisted, 200)

    assert.equal(
      persisted.body.data.name,
      'Updated Team Workspace'
    )

    console.log('PASS: Rename authorization and persistence')

    // Advanced membership API security tests

    const team = await request(
      'GET', `${path}/members`, admin.token
    )

    expectStatus(team, 200)

    const adminMember = team.body.data.items.find(
      item => item.userId === admin.id
    )

    const subMember = team.body.data.items.find(
      item => item.userId === subadmin.id
    )

    const userMember = team.body.data.items.find(
      item => item.userId === user.id
    )

    assert.ok(adminMember)
    assert.ok(subMember)
    assert.ok(userMember)

    const memberPath = id => `${path}/members/${id}`

    const changeRole = (token, id, role) =>
      request(
        'PATCH',
        `${memberPath(id)}/role`,
        token,
        { role }
      )

    const remove = (token, id) =>
      request('DELETE', memberPath(id), token)

    // Missing authentication

    expectStatus(
      await changeRole(null, userMember.id, 'ADMIN'),
      401
    )

    expectStatus(
      await remove(null, userMember.id),
      401
    )

    // Privilege escalation

    for (const member of [
      { account: subadmin, membership: subMember },
      { account: user, membership: userMember }
    ]) {
      expectStatus(
        await changeRole(
          member.account.token,
          member.membership.id,
          'ADMIN'
        ),
        403
      )

      expectStatus(
        await remove(
          member.account.token,
          adminMember.id
        ),
        403
      )
    }

    expectStatus(
      await changeRole(
        outsider.token, userMember.id, 'ADMIN'
      ),
      404
    )

    expectStatus(
      await remove(outsider.token, adminMember.id),
      404
    )

    console.log('PASS: Privilege escalation blocked')

    // Invalid payloads and membership IDs

    for (const payload of [
      {},
      { role: 'SUPER_ADMIN' },
      { role: 'OWNER' },
      { role: 'admin' },
      { role: null },
      { role: 'USER', userId: admin.id }
    ]) {
      expectStatus(
        await request(
          'PATCH',
          `${memberPath(userMember.id)}/role`,
          admin.token,
          payload
        ),
        400
      )
    }

    expectStatus(
      await changeRole(
        admin.token, 'invalid-id', 'USER'
      ),
      400
    )

    expectStatus(
      await remove(admin.token, 'invalid-id'),
      400
    )

    expectStatus(
      await changeRole(
        admin.token, randomUUID(), 'USER'
      ),
      404
    )

    expectStatus(
      await remove(admin.token, randomUUID()),
      404
    )

    console.log('PASS: Membership input validation')

    // Cross-workspace membership isolation

    const foreign = await db.query(
      `SELECT m.id
       FROM "WorkspaceMember" m
       JOIN "Workspace" w ON w.id = m."workspaceId"
       WHERE m."userId" = $1 AND w.slug = $2`,
      [outsider.id, `personal-${outsider.id}`]
    )

    assert.equal(foreign.rows.length, 1)

    expectStatus(
      await changeRole(
        admin.token, foreign.rows[0].id, 'USER'
      ),
      404
    )

    expectStatus(
      await remove(admin.token, foreign.rows[0].id),
      404
    )

    console.log('PASS: Cross-workspace mutations blocked')

    // Last ADMIN protection

    expectStatus(
      await changeRole(
        admin.token, adminMember.id, 'USER'
      ),
      409
    )

    expectStatus(
      await remove(admin.token, adminMember.id),
      409
    )

    console.log('PASS: Last ADMIN protection')

    // Dynamic role changes using actual APIs

    const demoted = await changeRole(
      admin.token, subMember.id, 'USER'
    )

    expectStatus(demoted, 200)
    assert.equal(demoted.body.data.role, 'USER')

    expectStatus(
      await request(
        'GET', `${path}/members`, subadmin.token
      ),
      403
    )

    const promoted = await changeRole(
      admin.token, subMember.id, 'SUB_ADMIN'
    )

    expectStatus(promoted, 200)
    assert.equal(promoted.body.data.role, 'SUB_ADMIN')

    expectStatus(
      await request(
        'GET', `${path}/members`, subadmin.token
      ),
      200
    )

    console.log('PASS: API-based dynamic role enforcement')

    // Actual membership removal

    expectStatus(
      await remove(admin.token, userMember.id),
      200
    )

    expectStatus(
      await request('GET', path, user.token),
      404
    )

    expectStatus(
      await request(
        'GET', `${path}/members`, user.token
      ),
      404
    )

    expectStatus(
      await remove(admin.token, userMember.id),
      404
    )

    expectStatus(
      await request('GET', '/auth/me', user.token),
      200
    )

    const removed = await db.query(
      `SELECT COUNT(*)::int AS total
       FROM "WorkspaceMember"
       WHERE id = $1`,
      [userMember.id]
    )

    assert.equal(removed.rows[0].total, 0)

    console.log('PASS: Membership removed without deleting account')

    // Personal workspace owner protection

    const personal = await db.query(
      `SELECT w.id AS "workspaceId", m.id AS "memberId"
       FROM "Workspace" w
       JOIN "WorkspaceMember" m ON m."workspaceId" = w.id
       WHERE w.slug = $1 AND m."userId" = $2`,
      [`personal-${admin.id}`, admin.id]
    )

    assert.equal(personal.rows.length, 1)

    const personalWorkspace = personal.rows[0]

    await db.query(
      `INSERT INTO "WorkspaceMember"
       (id, "workspaceId", "userId", role,
        "createdAt", "updatedAt")
       VALUES ($1, $2, $3, 'ADMIN', NOW(), NOW())`,
      [
        randomUUID(),
        personalWorkspace.workspaceId,
        subadmin.id
      ]
    )

    const personalPath =
      `/workspaces/${personalWorkspace.workspaceId}/members/${personalWorkspace.memberId}`

    const personalDemotion = await request(
      'PATCH',
      `${personalPath}/role`,
      subadmin.token,
      { role: 'USER' }
    )

    expectStatus(personalDemotion, 409)
    assert.match(
      personalDemotion.body.message,
      /personal workspace owner/i
    )

    const personalRemoval = await request(
      'DELETE', personalPath, subadmin.token
    )

    expectStatus(personalRemoval, 409)
    assert.match(
      personalRemoval.body.message,
      /personal workspace owner/i
    )

    console.log('PASS: Personal workspace owner protection')

    // Concurrent ADMIN demotion

    expectStatus(
      await changeRole(
        admin.token, subMember.id, 'ADMIN'
      ),
      200
    )

    const concurrent = await Promise.all([
      changeRole(
        admin.token, adminMember.id, 'USER'
      ),
      changeRole(
        subadmin.token, subMember.id, 'USER'
      )
    ])

    assert.deepEqual(
      concurrent.map(result => result.status).sort(),
      [200, 409]
    )

    const remainingAdmins = await db.query(
      `SELECT "userId"
       FROM "WorkspaceMember"
       WHERE "workspaceId" = $1 AND role = 'ADMIN'`,
      [workspace.id]
    )

    assert.equal(remainingAdmins.rows.length, 1)

    const survivingAdmin =
      remainingAdmins.rows[0].userId === admin.id
        ? admin
        : subadmin

    const survivingMember =
      survivingAdmin.id === admin.id
        ? adminMember
        : subMember

    const demotedMember =
      survivingAdmin.id === admin.id
        ? subMember
        : adminMember

    console.log('PASS: Concurrent ADMIN demotion protection')

    // Restore two administrators for removal race

    expectStatus(
      await changeRole(
        survivingAdmin.token,
        demotedMember.id,
        'ADMIN'
      ),
      200
    )

    const concurrentRemoval = await Promise.all([
      remove(admin.token, adminMember.id),
      remove(subadmin.token, subMember.id)
    ])

    assert.deepEqual(
      concurrentRemoval.map(result => result.status).sort(),
      [200, 409]
    )

    const finalAdmins = await db.query(
      `SELECT "userId"
       FROM "WorkspaceMember"
       WHERE "workspaceId" = $1 AND role = 'ADMIN'`,
      [workspace.id]
    )

    assert.equal(finalAdmins.rows.length, 1)

    const finalAdmin =
      finalAdmins.rows[0].userId === admin.id
        ? admin
        : subadmin

    expectStatus(
      await request(
        'GET', `${path}/members`, finalAdmin.token
      ),
      200
    )

    console.log('PASS: Concurrent ADMIN removal protection')
    console.log('PASS: Workspace retains an active administrator')

  } finally {
    try {
      if (safeDatabase) {
        await db.query('BEGIN')

        try {
          const users = await db.query(
            'SELECT id FROM "User" WHERE email = ANY($1::text[])',
            [emails]
          )

          const ids = users.rows.map(row => row.id)

          const workspaces = await db.query(
            `SELECT DISTINCT m."workspaceId" AS id
             FROM "WorkspaceMember" m
             WHERE m."userId" = ANY($1::text[])
             AND NOT EXISTS (
               SELECT 1 FROM "WorkspaceMember" other
               WHERE other."workspaceId" = m."workspaceId"
               AND NOT (other."userId" = ANY($1::text[]))
             )`,
            [ids]
          )

          const workspaceIds = workspaces.rows.map(row => row.id)

          await db.query(
            `DELETE FROM "WorkspaceMember"
             WHERE "userId" = ANY($1::text[])
             AND "workspaceId" = ANY($2::text[])`,
            [ids, workspaceIds]
          )

          await db.query(
            'DELETE FROM "AuditLog" WHERE "workspaceId"=ANY($1::text[]) AND "actorUserId"=ANY($2::text[])',
            [workspaceIds, ids]
          )

          await db.query(
            'DELETE FROM "Workspace" WHERE id = ANY($1::text[])',
            [workspaceIds]
          )

          await db.query(
            `DELETE FROM "User"
             WHERE id = ANY($1::text[])
             AND email = ANY($2::text[])`,
            [ids, emails]
          )

          const remaining = await db.query(
            'SELECT COUNT(*)::int AS total FROM "User" WHERE email = ANY($1::text[])',
            [emails]
          )

          assert.equal(remaining.rows[0].total, 0)

          await db.query('COMMIT')

          console.log('PASS: Temporary test data cleaned')
        } catch (error) {
          await db.query('ROLLBACK')
          throw error
        }
      }
    } finally {
      await db.end()
    }
  }
})
