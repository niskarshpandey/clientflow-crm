const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')

const config = parse(readFileSync('.env.test'))

if (
  config.NODE_ENV !== 'test' ||
  config.PORT !== '5001' ||
  config.CLIENT_URL !== 'http://localhost:5174'
) {
  throw new Error('Invalid isolated test configuration')
}

const { assertTestDatabase } =
  require('../dist/config/test-database.js')

assertTestDatabase(config.DATABASE_URL)

for (const key of [
  'NODE_ENV',
  'PORT',
  'DATABASE_URL',
  'JWT_SECRET',
  'CLIENT_URL',
  'API_RATE_LIMIT',
  'AUTH_RATE_LIMIT',
  'RATE_LIMIT_WINDOW_MS'
]) {
  if (!config[key]) {
    throw new Error(`Missing test configuration: ${key}`)
  }

  process.env[key] = config[key]
}

require('../dist/config/env.js')
require('../dist/index.js')
