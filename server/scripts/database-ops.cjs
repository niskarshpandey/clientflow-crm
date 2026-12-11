// Run from server with an explicit operator connection. Never load application .env files.
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { createReadStream, existsSync, readFileSync, writeFileSync, mkdirSync } = require('node:fs')
const { resolve, isAbsolute } = require('node:path')
const { Client } = require('pg')

const [command, directory, confirmation] = process.argv.slice(2)
const { PGDATABASE, PGHOST, PGUSER, PGPORT, PGSSLMODE } = process.env
const file = resolve(directory || '.', 'database.dump')
const manifest = file + '.sha256'

function requireSafe(condition) {
  if (!condition) throw new Error('Safety check failed')
}
function run(tool, args, extra = {}) {
  const result = spawnSync(tool, args, {
    env: { ...process.env, ...extra }, stdio: 'ignore', timeout: 3600000
  })
  requireSafe(result.status === 0)
}
async function checksum() {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
async function verify() {
  requireSafe(isAbsolute(directory) && await checksum() === readFileSync(manifest, 'utf8').trim())
  run('pg_restore', ['--list', file])
}

async function main() {
  process.umask(0o077)
  if (command === 'verify') return verify()
  requireSafe(['backup','status','deploy','restore','check'].includes(command))
  requireSafe(PGHOST && PGUSER && PGDATABASE && PGPORT && process.env.PGPASSWORD)
  requireSafe(/^[a-z][a-z0-9_]+$/.test(PGDATABASE) && /^[a-z][a-z0-9_]+$/.test(PGUSER))
  requireSafe(/^[a-zA-Z0-9.-]+$/.test(PGHOST) && /^[0-9]+$/.test(PGPORT))
  requireSafe(!process.env.PGHOSTADDR && !process.env.PGSERVICE && !process.env.PGOPTIONS)
  const local = ['localhost','127.0.0.1'].includes(PGHOST)
  const recovery = /^clientflow_recovery_[a-z0-9_]+$/.test(PGDATABASE)
  requireSafe(PGSSLMODE === 'verify-full' || (local && PGSSLMODE === 'disable' &&
    (PGDATABASE === 'clientflow_test_db' || recovery)))
  const url = new URL('postgresql://' + PGHOST + ':' + PGPORT + '/' + PGDATABASE)
  url.username = PGUSER
  url.password = process.env.PGPASSWORD
  url.searchParams.set('sslmode', PGSSLMODE)
  const db = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 })
  await db.connect()
  try {
    const identity = await db.query('SELECT current_database() db, current_user usr')
    requireSafe(identity.rows[0].db === PGDATABASE && identity.rows[0].usr === PGUSER)
    if (command === 'backup') {
      requireSafe(isAbsolute(directory) && !existsSync(directory))
      mkdirSync(directory, { mode: 0o700 })
      run('pg_dump', ['--no-password','--format=custom','--file',file])
      writeFileSync(manifest, await checksum() + '\n', { flag: 'wx', mode: 0o600 })
      writeFileSync(file + '.source', JSON.stringify({ host: PGHOST, port: PGPORT, db: PGDATABASE }),
        { flag: 'wx', mode: 0o600 })
      await verify()
    } else if (command === 'restore') {
      requireSafe(local && recovery && PGUSER === 'clientflow_recovery' &&
        confirmation === 'restore-empty-' + PGDATABASE)
      await verify()
      const empty = await db.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' LIMIT 1`)
      requireSafe(empty.rowCount === 0)
      run('pg_restore', ['--no-password','--single-transaction','--exit-on-error','--no-owner',
        '--no-privileges','--dbname',PGDATABASE,file])
    } else if (command === 'check') {
      const migrations = await db.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')
      const expected = require('node:fs').readdirSync('prisma/migrations').filter(name => /^\d+_/.test(name))
      requireSafe(expected.length > 0 && expected.every(name => migrations.rows.some(row => row.migration_name === name)))
      const triggers = await db.query(`SELECT tgname FROM pg_trigger WHERE tgrelid='public."AuditLog"'::regclass AND tgenabled IN ('O','A')`)
      requireSafe(['validate_scope','no_delete','no_update','no_truncate'].every(key =>
        triggers.rows.some(row => row.tgname === 'AuditLog_' + key)))
      await db.query('SELECT id FROM "Notification" LIMIT 0')
    } else {
      if (command === 'deploy') {
        requireSafe(confirmation === 'deploy-' + PGDATABASE && PGUSER === 'clientflow_migrate')
        await verify()
        const source = JSON.parse(readFileSync(file + '.source', 'utf8'))
        requireSafe(source.host === PGHOST && source.port === PGPORT && source.db === PGDATABASE)
      }
      run(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', command,
        '--config','prisma7.config.ts'], { DATABASE_URL: url.href, DOTENV_CONFIG_PATH: '.env.ops-disabled' })
    }
  } finally { await db.end() }
}
main().then(() => console.log('Database operation completed.')).catch(() => {
  console.error('Database operation refused or failed. Check target, permissions, archive and prerequisites.')
  process.exitCode = 1
})
