const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID, createHash } = require('node:crypto')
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
    headers: response.headers,
    body: await response.json()
  }
}

function expectStatus(response, expected) {
  assert.equal(
    response.status,
    expected,
    `Expected HTTP ${expected}, received ${response.status}`
  )

  assert.equal(
    response.body.success,
    expected >= 200 && expected < 300
  )
}

test('Invitation API authorization and security', async () => {
  const config = parse(fs.readFileSync('.env.test'))

  assert.equal(config.NODE_ENV, 'test')
  assertTestDatabase(config.DATABASE_URL)

  const health = await request('GET', '/health')

  expectStatus(health, 200)
  assert.equal(health.body.environment, 'test')

  const db = new Client({
    connectionString: config.DATABASE_URL
  })

  const runId = randomUUID()
  const password = 'InvitationTestOnly@2026!'
  const emails = []
  const userIds = []
  const workspaceIds = []

  let identityVerified = false
  let passed = 0

  function pass(label) {
    passed++
    console.log(`PASS: ${label}`)
  }

  async function createUser(label) {
    const email = `inv-${label}-${runId}@example.com`

    emails.push(email)

    const registered = await request(
      'POST',
      '/auth/register',
      null,
      {
        name: `Invitation ${label}`,
        email,
        password
      }
    )

    expectStatus(registered, 201)

    const result = await request(
      'POST',
      '/auth/login',
      null,
      { email, password }
    )

    expectStatus(result, 200)

    const row = await db.query(`
      SELECT id FROM "User"
      WHERE email = $1
    `, [email])

    assert.equal(row.rowCount, 1)

    const id = row.rows[0].id

    userIds.push(id)

    const token = result.body.data?.token
      ?? result.body.token

    assert.equal(typeof token, 'string')
    assert.ok(token.length > 0)

    return { id, email, token }
  }

  async function createWorkspace(user, name) {
    const result = await request(
      'POST',
      '/workspaces',
      user.token,
      { name }
    )

    expectStatus(result, 201)

    const workspace = result.body.data

    assert.ok(workspace.id)
    workspaceIds.push(workspace.id)

    return workspace
  }

  async function addMember(workspaceId, userId, role) {
    await db.query(`
      INSERT INTO "WorkspaceMember"
      (
        id, "workspaceId", "userId",
        role, "createdAt", "updatedAt"
      )
      VALUES ($1, $2, $3, $4, NOW(), NOW())
    `, [
      randomUUID(),
      workspaceId,
      userId,
      role
    ])
  }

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

    identityVerified = true

    const admin = await createUser('admin')
    const subadmin = await createUser('subadmin')
    const user = await createUser('user')
    const outsider = await createUser('outsider')

    const workspace = await createWorkspace(
      admin,
      'Invitation Security Workspace'
    )

    const foreign = await createWorkspace(
      outsider,
      'Foreign Invitation Workspace'
    )

    await addMember(
      workspace.id,
      subadmin.id,
      'SUB_ADMIN'
    )

    await addMember(
      workspace.id,
      user.id,
      'USER'
    )

    const path =
      `/workspaces/${workspace.id}/invitations`

    const foreignPath =
      `/workspaces/${foreign.id}/invitations`

    const email =
      `recipient-${runId}@example.com`

    const payload = {
      email,
      role: 'USER'
    }

    const fakeId = randomUUID()

    // Authentication.

    expectStatus(
      await request('POST', path, null, payload),
      401
    )

    expectStatus(
      await request('GET', path),
      401
    )

    expectStatus(
      await request('DELETE', `${path}/${fakeId}`),
      401
    )

    pass('Unauthenticated requests blocked')

    // Role restrictions.

    for (const actor of [subadmin, user]) {
      expectStatus(
        await request(
          'POST', path, actor.token, payload
        ),
        403
      )

      expectStatus(
        await request('GET', path, actor.token),
        403
      )

      expectStatus(
        await request(
          'DELETE',
          `${path}/${fakeId}`,
          actor.token
        ),
        403
      )
    }

    pass('SUB_ADMIN and USER cannot manage invitations')

    // Workspace isolation.

    expectStatus(
      await request(
        'POST', path, outsider.token, payload
      ),
      404
    )

    expectStatus(
      await request('GET', path, outsider.token),
      404
    )

    expectStatus(
      await request(
        'DELETE',
        `${path}/${fakeId}`,
        outsider.token
      ),
      404
    )

    pass('Outsider access blocked')

    // Invalid input.

    for (const invalid of [
      {},
      { email: 'invalid', role: 'USER' },
      { email, role: 'ADMIN' },
      { email, role: 'SUPER_ADMIN' },
      { email, role: 'user' },
      { email, role: 'USER', status: 'ACCEPTED' },
      { email, role: 'USER', workspaceId: foreign.id }
    ]) {
      expectStatus(
        await request(
          'POST', path, admin.token, invalid
        ),
        400
      )
    }

    pass('Invalid invitation payloads blocked')

    // Existing member.

    expectStatus(
      await request(
        'POST',
        path,
        admin.token,
        { email: user.email, role: 'USER' }
      ),
      409
    )

    pass('Existing workspace member cannot be invited')

    // Personal workspace protection.

    const personal = await db.query(`
      SELECT id FROM "Workspace"
      WHERE slug = $1
    `, [`personal-${admin.id}`])

    assert.equal(personal.rowCount, 1)

    expectStatus(
      await request(
        'POST',
        `/workspaces/${personal.rows[0].id}/invitations`,
        admin.token,
        payload
      ),
      409
    )

    pass('Personal workspace invitations blocked')

    // Valid creation.

    const created = await request(
      'POST',
      path,
      admin.token,
      {
        email: `  ${email.toUpperCase()}  `,
        role: 'USER'
      }
    )

    expectStatus(created, 201)

    const invitation = created.body.data

    assert.equal(invitation.email, email)
    assert.equal(invitation.workspaceId, workspace.id)
    assert.equal(invitation.status, 'PENDING')
    assert.equal(invitation.role, 'USER')
    assert.match(invitation.token, /^[a-f0-9]{64}$/)
    assert.equal('tokenHash' in invitation, false)

    assert.equal(
      created.headers.get('cache-control'),
      'no-store'
    )

    pass('Valid invitation created with normalized email')

    // Verify token storage.

    const stored = await db.query(`
      SELECT "tokenHash", "expiresAt", "createdAt"
      FROM "WorkspaceInvitation"
      WHERE id = $1
    `, [invitation.id])

    assert.equal(stored.rowCount, 1)

    const expectedHash = createHash('sha256')
      .update(invitation.token)
      .digest('hex')

    assert.ok(
      stored.rows[0].tokenHash === expectedHash,
      'Stored token hash mismatch'
    )

    assert.ok(
      stored.rows[0].tokenHash !== invitation.token,
      'Plaintext token must not be stored'
    )

    const lifetime =
      stored.rows[0].expiresAt.getTime() -
      stored.rows[0].createdAt.getTime()

    assert.ok(
      lifetime > 0 &&
      lifetime <= 48 * 60 * 60 * 1000
    )

    const exactLifetime = await db.query(`
      SELECT
        EXTRACT(
          EPOCH FROM ("expiresAt" - "createdAt")
        )::int AS seconds,
        "createdAt" <=
          (NOW() AT TIME ZONE 'UTC') AS created_not_future,
        "expiresAt" >
          (NOW() AT TIME ZONE 'UTC') AS currently_valid
      FROM "WorkspaceInvitation"
      WHERE id = $1
    `, [invitation.id])

    assert.equal(exactLifetime.rowCount, 1)
    assert.equal(exactLifetime.rows[0].seconds, 172800)
    assert.equal(
      exactLifetime.rows[0].created_not_future,
      true
    )
    assert.equal(
      exactLifetime.rows[0].currently_valid,
      true
    )

    console.log('PASS: Exact UTC invitation lifetime verified')

    pass('Token hash and expiration verified')

    // Duplicate prevention.

    expectStatus(
      await request(
        'POST', path, admin.token, payload
      ),
      409
    )

    pass('Duplicate pending invitation blocked')

    // List and token confidentiality.

    const listed = await request(
      'GET',
      `${path}?page=1&limit=1`,
      admin.token
    )

    expectStatus(listed, 200)

    assert.equal(listed.body.data.items.length, 1)
    assert.equal(listed.body.data.pagination.total, 1)

    const item = listed.body.data.items[0]

    assert.equal(item.id, invitation.id)
    assert.equal('token' in item, false)
    assert.equal('tokenHash' in item, false)

    pass('List pagination and token confidentiality')

    for (const query of [
      '?page=0',
      '?limit=101',
      '?page=abc',
      '?unknown=true'
    ]) {
      expectStatus(
        await request(
          'GET', `${path}${query}`, admin.token
        ),
        400
      )
    }

    pass('Invalid pagination blocked')

    // Cross-workspace cancellation.

    expectStatus(
      await request(
        'DELETE',
        `${foreignPath}/${invitation.id}`,
        outsider.token
      ),
      404
    )

    pass('Cross-workspace cancellation blocked')

    expectStatus(
      await request(
        'DELETE',
        `${path}/invalid-id`,
        admin.token
      ),
      400
    )

    expectStatus(
      await request(
        'DELETE',
        `${path}/${fakeId}`,
        admin.token
      ),
      404
    )

    pass('Invalid and nonexistent invitation IDs handled')

    // Cancellation.

    const cancelled = await request(
      'DELETE',
      `${path}/${invitation.id}`,
      admin.token
    )

    expectStatus(cancelled, 200)

    assert.equal(
      cancelled.body.data.status,
      'CANCELLED'
    )

    assert.ok(cancelled.body.data.cancelledAt)
    assert.equal('token' in cancelled.body.data, false)
    assert.equal('tokenHash' in cancelled.body.data, false)

    expectStatus(
      await request(
        'DELETE',
        `${path}/${invitation.id}`,
        admin.token
      ),
      409
    )

    pass('Cancellation and repeated cancellation verified')

    // Re-invitation.

    const replacement = await request(
      'POST', path, admin.token, payload
    )

    expectStatus(replacement, 201)

    assert.notEqual(
      replacement.body.data.id,
      invitation.id
    )

    pass('Re-invitation after cancellation allowed')

    // Expiration.

    await db.query(`
      UPDATE "WorkspaceInvitation"
      SET "createdAt" = (NOW() AT TIME ZONE 'UTC') - INTERVAL '49 hours',
          "expiresAt" = (NOW() AT TIME ZONE 'UTC') - INTERVAL '1 hour'
      WHERE id = $1
    `, [replacement.body.data.id])

    const expiryFixture = await db.query(`
      SELECT
        "expiresAt" <=
          (NOW() AT TIME ZONE 'UTC') AS expired,
        "expiresAt" > "createdAt" AS valid_lifetime
      FROM "WorkspaceInvitation"
      WHERE id = $1
    `, [replacement.body.data.id])

    assert.equal(expiryFixture.rowCount, 1)
    assert.equal(expiryFixture.rows[0].expired, true)
    assert.equal(
      expiryFixture.rows[0].valid_lifetime,
      true
    )

    console.log('PASS: UTC expiration fixture verified')

    const expired = await request(
      'GET', path, admin.token
    )

    expectStatus(expired, 200)

    const expiredItem = expired.body.data.items.find(
      row => row.id === replacement.body.data.id
    )

    assert.equal(expiredItem.status, 'EXPIRED')

    pass('Automatic invitation expiration verified')

    expectStatus(
      await request(
        'POST', path, admin.token, payload
      ),
      201
    )

    pass('Re-invitation after expiration allowed')

    // Concurrent duplicate requests.

    const concurrentPayload = {
      email: `concurrent-${runId}@example.com`,
      role: 'SUB_ADMIN'
    }

    const concurrent = await Promise.all([
      request(
        'POST', path, admin.token, concurrentPayload
      ),
      request(
        'POST', path, admin.token, concurrentPayload
      )
    ])

    assert.deepEqual(
      concurrent.map(r => r.status).sort(),
      [201, 409]
    )

    const count = await db.query(`
      SELECT COUNT(*)::int AS count
      FROM "WorkspaceInvitation"
      WHERE "workspaceId" = $1
        AND email = $2
        AND status = 'PENDING'
    `, [
      workspace.id,
      concurrentPayload.email
    ])

    assert.equal(count.rows[0].count, 1)

    pass('Concurrent duplicate requests safely serialized')

    // Same email across separate workspaces.

    expectStatus(
      await request(
        'POST',
        foreignPath,
        outsider.token,
        payload
      ),
      201
    )

    pass('Same email allowed across separate workspaces')

    // Dynamic role authorization.

    const member = await db.query(`
      SELECT id FROM "WorkspaceMember"
      WHERE "workspaceId" = $1
        AND "userId" = $2
    `, [workspace.id, subadmin.id])

    assert.equal(member.rowCount, 1)

    const rolePath =
      `/workspaces/${workspace.id}/members/` +
      `${member.rows[0].id}/role`

    expectStatus(
      await request(
        'PATCH',
        rolePath,
        admin.token,
        { role: 'ADMIN' }
      ),
      200
    )

    expectStatus(
      await request('GET', path, subadmin.token),
      200
    )

    expectStatus(
      await request(
        'PATCH',
        rolePath,
        admin.token,
        { role: 'SUB_ADMIN' }
      ),
      200
    )

    expectStatus(
      await request('GET', path, subadmin.token),
      403
    )

    pass('Permission changes enforced using the same JWT')

    assert.equal(passed, 20)

    console.log(
      `Invitation API scenarios passed: ${passed}/20`
    )
  } finally {
    try {
      if (identityVerified && emails.length > 0) {
        await db.query('BEGIN')

        try {
          const users = await db.query(`
            SELECT id FROM "User"
            WHERE email = ANY($1::text[])
          `, [emails])

          const ids = users.rows.map(row => row.id)

          const personal = await db.query(`
            SELECT id FROM "Workspace"
            WHERE slug = ANY($1::text[])
          `, [
            ids.map(id => `personal-${id}`)
          ])

          const workspaces = [
            ...new Set([
              ...workspaceIds,
              ...personal.rows.map(row => row.id)
            ])
          ]

          const unexpected = await db.query(`
            SELECT COUNT(*)::int AS count
            FROM "WorkspaceMember"
            WHERE "workspaceId" = ANY($1::text[])
              AND NOT ("userId" = ANY($2::text[]))
          `, [workspaces, ids])

          assert.equal(unexpected.rows[0].count, 0)

          await db.query(`
            DELETE FROM "WorkspaceInvitation"
            WHERE "workspaceId" = ANY($1::text[])
          `, [workspaces])

          await db.query(`
            DELETE FROM "WorkspaceMember"
            WHERE "workspaceId" = ANY($1::text[])
          `, [workspaces])

          await db.query(
            'DELETE FROM "AuditLog" WHERE "workspaceId"=ANY($1::text[]) AND "actorUserId"=ANY($2::text[])',
            [workspaces, ids]
          )

          await db.query(`
            DELETE FROM "Workspace"
            WHERE id = ANY($1::text[])
          `, [workspaces])

          await db.query(`
            DELETE FROM "User"
            WHERE id = ANY($1::text[])
          `, [ids])

          await db.query('COMMIT')

          console.log('PASS: Temporary API fixtures cleaned')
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
