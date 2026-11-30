const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { randomUUID } = require('node:crypto')
const { once } = require('node:events')

const config = parse(readFileSync('.env.test'))

assert.equal(config.NODE_ENV, 'test')

const { assertTestDatabase } =
  require('../dist/config/test-database.js')

assertTestDatabase(config.DATABASE_URL)

Object.assign(process.env, config, {
  API_RATE_LIMIT: '100',
  AUTH_RATE_LIMIT: '2',
  RATE_LIMIT_WINDOW_MS: '60000'
})

const { env } = require('../dist/config/env.js')
const { prisma } = require('../dist/config/prisma.js')
const app = require('../dist/app.js').default

assert.equal(env.NODE_ENV, 'test')
assert.equal(env.AUTH_RATE_LIMIT, 2)
assert.equal(env.API_RATE_LIMIT, 100)

const accounts = []
const password = 'TestOnly!Password123'

let server
let base
let databaseVerified = false

async function request(endpoint, method, data, token) {
  const headers = {
    'Content-Type': 'application/json'
  }

  if (token) {
    headers.Authorization = 'Bearer ' + token
  }

  const response = await fetch(base + endpoint, {
    method,
    headers,
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10000)
  })

  return {
    status: response.status,
    headers: response.headers,
    body: await response.json()
  }
}

async function register() {
  const email = 'security-' + randomUUID() + '@example.com'

  accounts.push(email)

  const result = await request(
    '/auth/register',
    'POST',
    {
      name: 'Security Test User',
      email,
      password
    }
  )

  return { ...result, email }
}

async function run() {
  try {
    const identity = await prisma.$queryRaw`
      SELECT current_database() AS database,
             current_user AS username
    `

    assert.equal(identity[0].database, 'clientflow_test_db')
    assert.equal(identity[0].username, 'clientflow_test_app')

    databaseVerified = true

    console.log('PASS: Test database identity verified')

    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')

    base = 'http://127.0.0.1:' +
      server.address().port + '/api'

    const first = await register()
    assert.equal(first.status, 201)

    const second = await register()
    assert.equal(second.status, 201)

    const third = await register()
    assert.equal(third.status, 429)
    assert.ok(third.headers.get('retry-after'))

    console.log('PASS: Successful registrations counted')
    console.log('PASS: Third registration blocked')

    for (const account of [first, second]) {
      const user = await prisma.user.findUnique({
        where: { email: account.email },
        select: {
          id: true,
          name: true,
          role: true,
          workspaceMemberships: {
            include: {
              workspace: true
            }
          }
        }
      })

      assert.ok(user)
      assert.equal(user.role, 'USER')
      assert.equal(user.workspaceMemberships.length, 1)

      const membership = user.workspaceMemberships[0]

      assert.equal(membership.role, 'ADMIN')
      assert.equal(membership.userId, user.id)
      assert.equal(
        membership.workspace.slug,
        'personal-' + user.id
      )
      assert.equal(
        membership.workspace.name,
        user.name + "'s Workspace"
      )

      console.log('PASS: Automatic personal workspace verified')
    }

    const blockedUser = await prisma.user.findUnique({
      where: { email: third.email }
    })

    assert.equal(blockedUser, null)

    console.log('PASS: Blocked registration created no user')
    console.log('PASS: Platform and workspace roles separated')


    let token

    for (let i = 1; i <= 4; i++) {
      const login = await request(
        '/auth/login',
        'POST',
        {
          email: first.email,
          password
        }
      )

      assert.equal(login.status, 200)
      token = login.body.data.token
      assert.ok(token)

      console.log('PASS: Successful login', i)
    }

    console.log('PASS: Successful logins do not exhaust limit')
    console.log('PASS: Independent authentication limiters')

    for (let i = 1; i <= 5; i++) {
      const result = await request(
        '/settings/password',
        'PATCH',
        {
          currentPassword: 'IncorrectPassword123!',
          newPassword: 'NewTestPassword456!'
        },
        token
      )

      assert.equal(result.status, 400)

      console.log('PASS: Failed password change', i)
    }

    const blocked = await request(
      '/settings/password',
      'PATCH',
      {
        currentPassword: 'IncorrectPassword123!',
        newPassword: 'NewTestPassword456!'
      },
      token
    )

    assert.equal(blocked.status, 429)
    assert.ok(blocked.headers.get('retry-after'))

    console.log('PASS: Sixth password change blocked')

    for (let i = 1; i <= 2; i++) {
      const result = await request(
        '/auth/login',
        'POST',
        {
          email: first.email,
          password: 'WrongPassword123!'
        }
      )

      assert.equal(result.status, 401)
      console.log('PASS: Failed login', i)
    }

    const rejected = await request(
      '/auth/login',
      'POST',
      {
        email: first.email,
        password
      }
    )

    assert.equal(rejected.status, 429)

    console.log('PASS: Login blocked after failed attempts')

  } finally {
    try {
      if (server && server.listening) {
        await new Promise((resolve, reject) => {
          server.close(error => {
            if (error) reject(error)
            else resolve()
          })
        })
      }

      if (databaseVerified && accounts.length > 0) {
        const cleanup = await prisma.$transaction(async (tx) => {
          const users = await tx.user.findMany({
            where: {
              email: { in: accounts }
            },
            select: { id: true }
          })

          const userIds = users.map(user => user.id)
          const slugs = userIds.map(id => 'personal-' + id)

          const workspaces = await tx.workspace.findMany({
            where: {
              slug: { in: slugs }
            },
            select: { id: true }
          })

          const workspaceIds = workspaces.map(workspace => workspace.id)

          await tx.workspaceMember.deleteMany({
            where: {
              userId: { in: userIds },
              workspaceId: { in: workspaceIds }
            }
          })

          await tx.workspace.deleteMany({
            where: {
              id: { in: workspaceIds }
            }
          })

          const deleted = await tx.user.deleteMany({
            where: {
              id: { in: userIds },
              email: { in: accounts }
            }
          })

          assert.equal(deleted.count, users.length)

          return deleted
        })

        const remaining = await prisma.user.count({
          where: {
            email: { in: accounts }
          }
        })

        assert.equal(remaining, 0)

        console.log('PASS: Test accounts removed:', cleanup.count)
      }
    } finally {
      await prisma.$disconnect()
    }
  }

  console.log('ALL AUTH SECURITY EDGE CASES PASSED')
}

run().catch(error => {
  console.error('FAIL:', error.message)
  process.exitCode = 1
})