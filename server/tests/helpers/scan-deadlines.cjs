// Single, fixture-scoped scan for Playwright. Never start the worker loop.
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const env = require('dotenv').parse(readFileSync('.env.test'))
assert.equal(env.NODE_ENV, 'test')
require('../../dist/config/test-database.js').assertTestDatabase(env.DATABASE_URL)
Object.assign(process.env, env)
const { prisma } = require('../../dist/config/prisma.js')
const { scanWorkspace } = require('../../dist/modules/calendar/reminders.js')
async function main() {
  const [, , id, ownerId] = process.argv
  assert.ok(id && ownerId)
  await prisma.workspace.findFirstOrThrow({
    where: { id, OR: [
      { name: 'Calendar test ' + ownerId, members: {
        some: { userId: ownerId, role: 'ADMIN', user: { email: { startsWith: 'fixture-calendar-owner-' } } }
      } },
      { slug: 'personal-' + ownerId, members: {
      some: { userId: ownerId, role: 'ADMIN', user: { email: { startsWith: 'fixture-workspace-' } } }
      } }
    ] }
  })
  await scanWorkspace(id, new Date(), { ahead: 2, overdue: 1 })
}
main().catch(() => { process.exitCode = 1 }).finally(() => prisma.$disconnect())
