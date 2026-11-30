import { readFileSync } from 'node:fs'
import { parse } from 'dotenv'
import { defineConfig } from 'prisma/config'
import { assertTestDatabase } from './src/config/test-database'

const config = parse(readFileSync('.env.test'))

if (config.NODE_ENV !== 'test') {
  throw new Error('Test environment required')
}

const databaseUrl = config.DATABASE_URL

if (!databaseUrl) {
  throw new Error('Test database URL is missing')
}

assertTestDatabase(databaseUrl)

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: databaseUrl,
  },
})
