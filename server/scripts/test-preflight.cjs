const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { assertTestDatabase } = require('../dist/config/test-database.js')

async function verify() {
  const config = parse(readFileSync('.env.test'))

  assert.equal(config.NODE_ENV, 'test')
  assert.equal(config.PORT, '5001')
  assert.equal(config.CLIENT_URL, 'http://localhost:5174')

  assertTestDatabase(config.DATABASE_URL)

  const response = await fetch(
    'http://localhost:5001/api/health',
    { signal: AbortSignal.timeout(5000) }
  )

  assert.equal(response.status, 200)

  const health = await response.json()

  assert.equal(health.success, true)
  assert.equal(health.environment, 'test')

  const db = new Client({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 5000
  })

  try {
    await db.connect()

    const result = await db.query(
      'SELECT current_database() AS database, current_user AS username'
    )

    assert.equal(result.rows[0].database, 'clientflow_test_db')
    assert.equal(result.rows[0].username, 'clientflow_test_app')
  } finally {
    await db.end()
  }

  console.log('PASS: Test API environment')
  console.log('PASS: Test database identity')
  console.log('PASS: Test configuration safety')
  console.log('TEST PREFLIGHT PASSED')
}

verify().catch(error => {
  console.error('TEST PREFLIGHT FAILED:', error.message)
  process.exitCode = 1
})
