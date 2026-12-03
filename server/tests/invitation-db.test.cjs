const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID, randomBytes } = require('node:crypto')
const { parse } = require('dotenv')
const { Client } = require('pg')

const {
  assertTestDatabase
} = require('../dist/config/test-database.js')

test('Invitation database security constraints', async () => {
  const config = parse(fs.readFileSync('.env.test'))

  assert.equal(config.NODE_ENV, 'test')
  assertTestDatabase(config.DATABASE_URL)

  const db = new Client({
    connectionString: config.DATABASE_URL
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

    await db.query('BEGIN')
    await db.query("SET LOCAL lock_timeout = '5s'")
    await db.query("SET LOCAL statement_timeout = '15s'")

    const fixtures = await db.query(`
      SELECT "workspaceId", "userId"
      FROM "WorkspaceMember"
      WHERE role = 'ADMIN'
      ORDER BY id
    `)

    const actor = fixtures.rows[0]

    assert.ok(actor, 'Admin fixture missing')

    const other = fixtures.rows.find(
      row => row.workspaceId !== actor.workspaceId
    )

    assert.ok(other, 'Second workspace missing')

    const now = new Date()
    const expiry = new Date(
      now.getTime() + 48 * 60 * 60 * 1000
    )

    const email = `invite-${randomUUID()}@example.com`

    const hash = () => randomBytes(32).toString('hex')

    const base = {
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      email,
      role: 'USER',
      tokenHash: hash(),
      status: 'PENDING',
      invitedById: actor.userId,
      acceptedById: null,
      expiresAt: expiry,
      acceptedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now
    }

    async function insert(overrides = {}) {
      const row = {
        ...base,
        id: randomUUID(),
        tokenHash: hash(),
        ...overrides
      }

      const columns = Object.keys(row)

      const values = Object.values(row)

      const placeholders = columns.map(
        (_, i) => `$${i + 1}`
      )

      await db.query(`
        INSERT INTO "WorkspaceInvitation"
        (${columns.map(c => `"${c}"`).join(', ')})
        VALUES (${placeholders.join(', ')})
      `, values)

      return row
    }

    let passed = 0

    function pass(label) {
      passed++
      console.log(`PASS: ${label}`)
    }

    async function reject(label, overrides, code, constraint) {
      await db.query('SAVEPOINT security_check')

      try {
        await assert.rejects(
          () => insert(overrides),
          error => {
            assert.equal(error.code, code)

            if (constraint) {
              assert.equal(error.constraint, constraint)
            }

            return true
          }
        )

        pass(label)
      } finally {
        await db.query(
          'ROLLBACK TO SAVEPOINT security_check'
        )

        await db.query(
          'RELEASE SAVEPOINT security_check'
        )
      }
    }

    const original = await insert()

    pass('Valid pending invitation accepted')

    await reject(
      'Duplicate pending invitation blocked',
      {},
      '23505',
      'WorkspaceInvitation_pending_email_key'
    )

    await reject(
      'Duplicate token hash blocked',
      {
        email: `different-${email}`,
        tokenHash: original.tokenHash
      },
      '23505',
      'WorkspaceInvitation_tokenHash_key'
    )

    await reject(
      'Uppercase email blocked',
      { email: 'UPPER@example.com' },
      '23514',
      'WorkspaceInvitation_email_check'
    )

    await reject(
      'Empty email blocked',
      { email: '' },
      '23514',
      'WorkspaceInvitation_email_check'
    )

    await reject(
      'Invalid hash blocked',
      {
        email: `hash-${email}`,
        tokenHash: 'invalid'
      },
      '23514',
      'WorkspaceInvitation_token_hash_check'
    )

    await reject(
      'Invalid expiry blocked',
      {
        email: `expiry-${email}`,
        expiresAt: new Date(now.getTime() - 1000)
      },
      '23514',
      'WorkspaceInvitation_expiry_check'
    )

    await reject(
      'Pending invitation with acceptance data blocked',
      {
        email: `pending-${email}`,
        acceptedById: actor.userId,
        acceptedAt: now
      },
      '23514',
      'WorkspaceInvitation_lifecycle_check'
    )

    await reject(
      'Accepted invitation without recipient blocked',
      {
        email: `accepted-${email}`,
        status: 'ACCEPTED'
      },
      '23514',
      'WorkspaceInvitation_lifecycle_check'
    )

    await reject(
      'Acceptance after expiry blocked',
      {
        email: `late-${email}`,
        status: 'ACCEPTED',
        acceptedById: actor.userId,
        acceptedAt: new Date(expiry.getTime() + 1000)
      },
      '23514',
      'WorkspaceInvitation_lifecycle_check'
    )

    await reject(
      'Cancelled invitation without timestamp blocked',
      {
        email: `cancel-${email}`,
        status: 'CANCELLED'
      },
      '23514',
      'WorkspaceInvitation_lifecycle_check'
    )

    await reject(
      'Nonexistent workspace blocked',
      {
        workspaceId: randomUUID(),
        email: `workspace-${email}`
      },
      '23503',
      'WorkspaceInvitation_workspaceId_fkey'
    )

    await reject(
      'Nonexistent inviter blocked',
      {
        email: `inviter-${email}`,
        invitedById: randomUUID()
      },
      '23503',
      'WorkspaceInvitation_invitedById_fkey'
    )

    await reject(
      'Nonexistent recipient blocked',
      {
        email: `recipient-${email}`,
        status: 'ACCEPTED',
        acceptedById: randomUUID(),
        acceptedAt: now
      },
      '23503',
      'WorkspaceInvitation_acceptedById_fkey'
    )

    await reject(
      'Direct ADMIN invitation blocked',
      {
        email: `admin-${email}`,
        role: 'ADMIN'
      },
      '22P02'
    )

    await insert({
      workspaceId: other.workspaceId,
      invitedById: other.userId
    })

    pass('Same email allowed in different workspace')

    await db.query(`
      UPDATE "WorkspaceInvitation"
      SET status = 'CANCELLED',
          "cancelledAt" = $1
      WHERE id = $2
    `, [now, original.id])

    const replacement = await insert()

    pass('Re-invitation after cancellation allowed')

    await db.query(`
      UPDATE "WorkspaceInvitation"
      SET status = 'EXPIRED',
          "createdAt" = $2,
          "expiresAt" = $3
      WHERE id = $1
    `, [
      replacement.id,
      new Date(now.getTime() - 49 * 60 * 60 * 1000),
      new Date(now.getTime() - 60 * 60 * 1000)
    ])

    await insert()

    pass('Re-invitation after expiration allowed')

    await insert({
      email: `valid-accepted-${email}`,
      status: 'ACCEPTED',
      acceptedById: actor.userId,
      acceptedAt: now
    })

    pass('Valid accepted lifecycle allowed')

    await insert({
      email: `subadmin-${email}`,
      role: 'SUB_ADMIN'
    })

    pass('Valid SUB_ADMIN invitation allowed')

    assert.equal(passed, 20)

    console.log(`Security assertions passed: ${passed}/20`)
  } finally {
    try {
      await db.query('ROLLBACK')
    } finally {
      await db.end()
    }
  }
})
