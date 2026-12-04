const assert = require('node:assert/strict')
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs')
const { resolve, join } = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { parse } = require('dotenv')
const { Client } = require('pg')

const {
  assertTestDatabase,
} = require('../dist/config/test-database.js')

const mode = process.argv[2]
const action = process.argv[3]
const directory = process.argv[4]

assert.ok(['test', 'development'].includes(mode))
assert.ok(['backup', 'verify'].includes(action))
assert.ok(directory)

const config = parse(readFileSync(
  resolve(mode === 'test' ? '.env.test' : '.env')
))

const url = new URL(config.DATABASE_URL)

const expectedDatabase = mode === 'test'
  ? 'clientflow_test_db'
  : 'clientflow_db'

const expectedUser = mode === 'test'
  ? 'clientflow_test_app'
  : 'clientflow_app'

assert.ok(['postgresql:', 'postgres:'].includes(url.protocol))
assert.equal(url.hostname, 'localhost')
assert.equal(url.port, '5432')
assert.equal(url.pathname, `/${expectedDatabase}`)
assert.equal(decodeURIComponent(url.username), expectedUser)
assert.equal(url.search, '?schema=public')
assert.equal(url.hash, '')

if (mode === 'test') {
  assert.equal(config.NODE_ENV, 'test')
  assertTestDatabase(config.DATABASE_URL)
} else {
  assert.equal(config.NODE_ENV || 'development', 'development')
}

url.search = ''

const tables = [
  'User',
  'Workspace',
  'WorkspaceMember',
  'WorkspaceInvitation',
  'Lead',
  'Client',
  'Project',
  'Task',
  'BusinessProfile',
]

function hash(value) {
  return createHash('sha256').update(value).digest('hex')
}

async function snapshot(db) {
  const result = {}

  await db.query(
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
  )

  try {
    await db.query("SET LOCAL TIME ZONE 'UTC'")

    for (const table of tables) {
      const projection = table === 'User'
        ? `to_jsonb(t) - 'emailVerifiedAt'`
        : 'to_jsonb(t)'

      const rows = await db.query(`
        SELECT t.id, (${projection})::text AS payload
        FROM public."${table}" t
        ORDER BY t.id
      `)

      result[table] = {
        count: rows.rowCount,
        fingerprint: hash(JSON.stringify(rows.rows)),
      }

      console.log(`${table}: ${rows.rowCount} records`)
    }

    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  }
}

async function main() {
  const db = new Client({
    connectionString: url.toString(),
    connectionTimeoutMillis: 5000,
  })

  await db.connect()

  try {
    const identity = await db.query(`
      SELECT current_database() AS database,
             current_user AS username
    `)

    assert.equal(identity.rows[0].database, expectedDatabase)
    assert.equal(identity.rows[0].username, expectedUser)

    console.log(`PASS: Database identity verified: ${expectedDatabase}`)

    if (action === 'backup') {
      mkdirSync(directory, { recursive: false })

      const backupFile = join(directory, 'database.dump')

      const before = await snapshot(db)

      execFileSync('pg_dump', [
        '-h', 'localhost',
        '-p', '5432',
        '-U', expectedUser,
        '-d', expectedDatabase,
        '-Fc',
        '--no-password',
        '-f', backupFile,
      ], {
        env: {
          ...process.env,
          PGPASSWORD: decodeURIComponent(url.password),
        },
        stdio: 'inherit',
      })

      const archive = execFileSync(
        'pg_restore',
        ['--list', backupFile],
        { encoding: 'utf8' }
      )

      writeFileSync(join(directory, 'restore-list.txt'), archive)

      const after = await snapshot(db)

      assert.deepEqual(after, before, 'Database changed during backup')

      const metadata = {
        database: expectedDatabase,
        backupHash: hash(readFileSync(backupFile)),
        tables: before,
      }

      writeFileSync(
        join(directory, 'fingerprints.json'),
        JSON.stringify(metadata, null, 2)
      )

      console.log('PASS: Database backup created')
      console.log('PASS: Backup archive readable')
      console.log('PASS: Original record fingerprints captured')
    } else {
      const metadata = JSON.parse(readFileSync(
        join(directory, 'fingerprints.json'),
        'utf8'
      ))

      assert.equal(metadata.database, expectedDatabase)

      assert.equal(
        hash(readFileSync(join(directory, 'database.dump'))),
        metadata.backupHash
      )

      const current = await snapshot(db)

      assert.deepEqual(current, metadata.tables)

      const verified = await db.query(`
        SELECT count(*)::int AS count
        FROM public."User"
        WHERE "emailVerifiedAt" IS NOT NULL
      `)

      assert.equal(verified.rows[0].count, 0)

      const tokens = await db.query(`
        SELECT count(*)::int AS count
        FROM public."EmailVerificationToken"
      `)

      assert.equal(tokens.rows[0].count, 0)

      console.log('PASS: Backup checksum verified')
      console.log('PASS: All original records preserved')
      console.log('PASS: Existing accounts remain unverified')
      console.log('PASS: Verification token table is empty')
    }
  } finally {
    await db.end()
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
