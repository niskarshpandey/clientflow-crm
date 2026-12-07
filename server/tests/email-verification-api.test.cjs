const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { parse } = require('dotenv')

const {
  assertTestDatabase,
} = require('../dist/config/test-database.js')

const config = parse(readFileSync(
  resolve(__dirname, '../.env.test')
))

assert.equal(config.NODE_ENV, 'test')
assert.equal(config.PORT, '5001')
assertTestDatabase(config.DATABASE_URL)

for (const [key, value] of Object.entries(config)) {
  process.env[key] = value
}

const { prisma } = require('../dist/config/prisma.js')

const {
  issueEmailVerification,
} = require('../dist/modules/auth/email-verification.service.js')

const {
  generateVerificationToken,
} = require('../dist/modules/auth/email-verification-token.js')

const {
  createFixtureSession,
} = require('./helpers/workspace-fixtures.cjs')

const baseUrl = 'http://localhost:5001/api/auth'

async function request(path, token, body, method = 'POST') {
  const headers = {
    'Content-Type': 'application/json',
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: method === 'GET'
      ? undefined
      : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })

  return {
    status: response.status,
    headers: response.headers,
    body: await response.json(),
  }
}

function expectResponse(result, status, code) {
  assert.equal(result.status, status)

  if (code) {
    assert.equal(result.body.code, code)
  }

  assert.equal(
    result.body.success,
    status >= 200 && status < 300
  )
}

function expectNoSecrets(result, token) {
  const serialized = JSON.stringify(result.body)

  assert.doesNotMatch(
    serialized,
    /"(token|tokenHash|password|SMTP_PASSWORD)"\s*:/
  )

  if (token) {
    assert.ok(!serialized.includes(token))
  }
}

async function expectDatabaseIdentity() {
  const identity = await prisma.$queryRaw`
    SELECT current_database() AS database,
           current_user AS username
  `

  assert.equal(identity[0].database, 'clientflow_test_db')
  assert.equal(identity[0].username, 'clientflow_test_app')
}

test('Authenticated verification API security', async () => {
  await expectDatabaseIdentity()

  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('api-verify')
    const outsider = await fixtures.createUser('api-outsider')

    const requestPath = '/verification/request'
    const confirmPath = '/verification/confirm'

    for (const path of [requestPath, confirmPath]) {
      const result = await request(path, null, {})
      expectResponse(result, 401)
    }

    console.log('PASS: Authentication required')

    const invalidAuth = await request(
      confirmPath,
      'invalid-jwt',
      {}
    )

    expectResponse(invalidAuth, 401)

    console.log('PASS: Invalid JWT rejected')

    const invalidRequest = await request(
      requestPath,
      account.token,
      {
        email: outsider.email,
        userId: outsider.id,
      }
    )

    expectResponse(invalidRequest, 400, 'INVALID_INPUT')

    console.log('PASS: Account override rejected')

    const unavailable = await request(
      requestPath,
      account.token,
      {}
    )

    expectResponse(
      unavailable,
      503,
      'DELIVERY_UNAVAILABLE'
    )

    expectNoSecrets(unavailable)

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId: account.id },
      }),
      0
    )

    console.log('PASS: Unavailable mail creates no token')

    const initial = await request(
      '/me',
      account.token,
      undefined,
      'GET'
    )

    expectResponse(initial, 200)

    const initialUser =
      initial.body.data?.user ??
      initial.body.data ??
      initial.body.user

    assert.equal(initialUser.id, account.id)
    assert.equal(initialUser.emailVerifiedAt, null)

    console.log('PASS: Initial account is unverified')

    const issued = await issueEmailVerification(account.id)

    assert.equal(issued.status, 'ISSUED')

    const malformed = await request(
      confirmPath,
      account.token,
      { token: 'invalid' }
    )

    expectResponse(malformed, 400, 'INVALID_TOKEN')

    const extraFields = await request(
      confirmPath,
      account.token,
      {
        token: issued.token,
        userId: outsider.id,
      }
    )

    expectResponse(extraFields, 400, 'INVALID_TOKEN')

    console.log('PASS: Strict confirmation validation')

    const crossAccount = await request(
      confirmPath,
      outsider.token,
      { token: issued.token }
    )

    expectResponse(crossAccount, 400, 'INVALID_TOKEN')

    console.log('PASS: Cross-account verification blocked')

    const wrong = await request(
      confirmPath,
      account.token,
      { token: generateVerificationToken().token }
    )

    expectResponse(wrong, 400, 'INVALID_TOKEN')

    const now = Date.now()

    await prisma.emailVerificationToken.update({
      where: { userId: account.id },
      data: {
        createdAt: new Date(now - 86401000),
        expiresAt: new Date(now - 1000),
      },
    })

    const expired = await request(
      confirmPath,
      account.token,
      { token: issued.token }
    )

    expectResponse(expired, 410, 'EXPIRED_TOKEN')

    console.log('PASS: Expired token rejected by API')

    const replacement = await issueEmailVerification(
      account.id
    )

    assert.equal(replacement.status, 'ISSUED')

    const old = await request(
      confirmPath,
      account.token,
      { token: issued.token }
    )

    expectResponse(old, 400, 'INVALID_TOKEN')

    console.log('PASS: Replaced token rejected')

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(
          confirmPath,
          account.token,
          { token: replacement.token }
        )
      )
    )

    assert.equal(
      results.filter(r =>
        r.status === 200 &&
        r.body.code === 'EMAIL_VERIFIED'
      ).length,
      1
    )

    assert.equal(
      results.filter(r =>
        r.status === 400 &&
        r.body.code === 'INVALID_TOKEN'
      ).length,
      4
    )

    for (const result of results) {
      expectNoSecrets(result, replacement.token)

      assert.match(
        result.headers.get('cache-control') || '',
        /no-store/i
      )
    }

    console.log('PASS: Concurrent API confirmation succeeds once')
    console.log('PASS: Sensitive responses are not cacheable')
    console.log('PASS: Raw verification token is not exposed')

    const replay = await request(
      confirmPath,
      account.token,
      { token: replacement.token }
    )

    expectResponse(replay, 400, 'INVALID_TOKEN')

    console.log('PASS: Token replay rejected')

    const current = await request(
      '/me',
      account.token,
      undefined,
      'GET'
    )

    expectResponse(current, 200)

    const currentUser =
      current.body.data?.user ??
      current.body.data ??
      current.body.user

    assert.equal(currentUser.id, account.id)
    assert.equal(typeof currentUser.emailVerifiedAt, 'string')

    assert.ok(
      Number.isFinite(
        Date.parse(currentUser.emailVerifiedAt)
      )
    )

    const verified = await prisma.user.findUniqueOrThrow({
      where: { id: account.id },
      select: { emailVerifiedAt: true },
    })

    assert.equal(
      currentUser.emailVerifiedAt,
      verified.emailVerifiedAt.toISOString()
    )

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId: account.id },
      }),
      0
    )

    const other = await prisma.user.findUniqueOrThrow({
      where: { id: outsider.id },
      select: { emailVerifiedAt: true },
    })

    assert.equal(other.emailVerifiedAt, null)

    const alreadyVerified = await request(
      requestPath,
      account.token,
      {}
    )

    expectResponse(
      alreadyVerified,
      200,
      'ALREADY_VERIFIED'
    )

    expectNoSecrets(alreadyVerified)

    assert.match(
      alreadyVerified.headers.get('cache-control') || '',
      /no-store/i
    )

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId: account.id },
      }),
      0
    )

    const unchanged = await prisma.user.findUniqueOrThrow({
      where: { id: account.id },
      select: { emailVerifiedAt: true },
    })

    assert.equal(
      unchanged.emailVerifiedAt.toISOString(),
      verified.emailVerifiedAt.toISOString()
    )

    console.log('PASS: Verified account request succeeds without SMTP')

    console.log('PASS: Current user API reflects verification')
    console.log('PASS: Token consumed after verification')
    console.log('PASS: Other account remains unverified')
  } finally {
    await fixtures.cleanup()
  }
})

test('Authenticated verification rate limit isolation', async () => {
  await expectDatabaseIdentity()

  const fixtures = await createFixtureSession()

  try {
    const account = await fixtures.createUser('quota-main')
    const other = await fixtures.createUser('quota-other')

    for (let i = 0; i < 5; i++) {
      const result = await request(
        '/verification/request',
        account.token,
        {}
      )

      expectResponse(
        result,
        503,
        'DELIVERY_UNAVAILABLE'
      )
    }

    const blockedRequest = await request(
      '/verification/request',
      account.token,
      {}
    )

    expectResponse(
      blockedRequest,
      429,
      'RATE_LIMITED'
    )

    assert.ok(
      Number(blockedRequest.headers.get('retry-after')) > 0
    )

    console.log('PASS: Sixth verification request rate limited')

    for (let i = 0; i < 20; i++) {
      const result = await request(
        '/verification/confirm',
        account.token,
        { token: generateVerificationToken().token }
      )

      expectResponse(result, 400, 'INVALID_TOKEN')
    }

    const blockedConfirm = await request(
      '/verification/confirm',
      account.token,
      { token: generateVerificationToken().token }
    )

    expectResponse(
      blockedConfirm,
      429,
      'RATE_LIMITED'
    )

    assert.ok(
      Number(blockedConfirm.headers.get('retry-after')) > 0
    )

    console.log('PASS: Twenty-first confirmation rate limited')
    console.log('PASS: Request and confirmation quotas independent')

    const otherRequest = await request(
      '/verification/request',
      other.token,
      {}
    )

    expectResponse(
      otherRequest,
      503,
      'DELIVERY_UNAVAILABLE'
    )

    const otherConfirm = await request(
      '/verification/confirm',
      other.token,
      { token: generateVerificationToken().token }
    )

    expectResponse(
      otherConfirm,
      400,
      'INVALID_TOKEN'
    )

    console.log('PASS: Other user quota unaffected')

    for (const result of [
      blockedRequest,
      blockedConfirm,
    ]) {
      assert.match(
        result.headers.get('cache-control') || '',
        /no-store/i
      )

      expectNoSecrets(result)
    }

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: {
          userId: {
            in: [account.id, other.id],
          },
        },
      }),
      0
    )

    console.log('PASS: Rate-limited requests create no tokens')
  } finally {
    await fixtures.cleanup()
  }
})

test.after(async () => {
  await prisma.$disconnect()
})
