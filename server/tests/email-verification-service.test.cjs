const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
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

const {
  prisma,
} = require('../dist/config/prisma.js')

const {
  issueEmailVerification,
  confirmEmailVerification,
} = require('../dist/modules/auth/email-verification.service.js')

const {
  hashVerificationToken,
  generateVerificationToken,
} = require('../dist/modules/auth/email-verification-token.js')

const {
  createFixtureSession,
} = require('./helpers/workspace-fixtures.cjs')

test('Email verification security and lifecycle', async () => {
  let fixtures

  try {
    const identity = await prisma.$queryRaw`
      SELECT current_database() AS database,
             current_user AS username
    `

    assert.equal(
      identity[0].database,
      'clientflow_test_db'
    )

    assert.equal(
      identity[0].username,
      'clientflow_test_app'
    )

    console.log('PASS: Test database identity')

    fixtures = await createFixtureSession()

    const account = await fixtures.createUser('verify-main')
    const outsider = await fixtures.createUser('verify-other')

    const userId = account.id

    const initial = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    })

    assert.equal(initial.emailVerifiedAt, null)

    console.log('PASS: New account starts unverified')

    const missing = await issueEmailVerification(randomUUID())

    assert.equal(missing.status, 'NOT_FOUND')

    console.log('PASS: Unknown account rejected')

    const requests = await Promise.all(
      Array.from(
        { length: 5 },
        () => issueEmailVerification(userId)
      )
    )

    const issued = requests.filter(
      result => result.status === 'ISSUED'
    )

    const cooldowns = requests.filter(
      result => result.status === 'COOLDOWN'
    )

    assert.equal(issued.length, 1)
    assert.equal(cooldowns.length, 4)

    for (const result of cooldowns) {
      assert.ok(result.retryAfterSeconds > 0)
      assert.ok(result.retryAfterSeconds <= 60)
    }

    console.log('PASS: Concurrent requests issue only one token')

    const first = issued[0]

    const stored = await prisma.emailVerificationToken.findUniqueOrThrow({
      where: { userId },
    })

    assert.equal(
      stored.tokenHash,
      hashVerificationToken(first.token)
    )

    assert.notEqual(stored.tokenHash, first.token)
    assert.equal(stored.email, account.email)

    assert.equal(
      stored.expiresAt.getTime() -
      stored.createdAt.getTime(),
      86400000
    )

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId },
      }),
      1
    )

    console.log('PASS: Token hash and exact expiration verified')

    const immediate = await issueEmailVerification(userId)

    assert.equal(immediate.status, 'COOLDOWN')

    console.log('PASS: Resend cooldown enforced')

    const invalid = await confirmEmailVerification(
      userId,
      'invalid-token'
    )

    assert.equal(invalid.status, 'INVALID_TOKEN')

    const wrong = await confirmEmailVerification(
      userId,
      generateVerificationToken().token
    )

    assert.equal(wrong.status, 'INVALID_TOKEN')

    console.log('PASS: Malformed and incorrect tokens rejected')

    const crossAccount = await confirmEmailVerification(
      outsider.id,
      first.token
    )

    assert.equal(crossAccount.status, 'INVALID_TOKEN')

    console.log('PASS: Cross-account token rejected')

    const wrongEmail = `mismatch-${randomUUID()}@example.com`

    await prisma.emailVerificationToken.update({
      where: { userId },
      data: { email: wrongEmail },
    })

    const mismatch = await confirmEmailVerification(
      userId,
      first.token
    )

    assert.equal(mismatch.status, 'INVALID_TOKEN')

    await prisma.emailVerificationToken.update({
      where: { userId },
      data: { email: account.email },
    })

    console.log('PASS: Email mismatch rejected')

    const now = Date.now()

    await prisma.emailVerificationToken.update({
      where: { userId },
      data: {
        createdAt: new Date(now - 86401000),
        expiresAt: new Date(now - 1000),
      },
    })

    const expired = await confirmEmailVerification(
      userId,
      first.token
    )

    assert.equal(expired.status, 'EXPIRED_TOKEN')

    console.log('PASS: Expired token rejected')

    const second = await issueEmailVerification(userId)

    assert.equal(second.status, 'ISSUED')
    assert.notEqual(second.token, first.token)

    console.log('PASS: Token can be replaced after cooldown')

    const oldToken = await confirmEmailVerification(
      userId,
      first.token
    )

    assert.equal(oldToken.status, 'INVALID_TOKEN')

    console.log('PASS: Previous token invalidated')

    const before = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    })

    assert.equal(before.emailVerifiedAt, null)

    console.log('PASS: Failed verification does not verify account')

    const confirmations = await Promise.all(
      Array.from(
        { length: 5 },
        () => confirmEmailVerification(
          userId,
          second.token
        )
      )
    )

    assert.equal(
      confirmations.filter(
        result => result.status === 'VERIFIED'
      ).length,
      1
    )

    assert.equal(
      confirmations.filter(
        result => result.status === 'INVALID_TOKEN'
      ).length,
      4
    )

    console.log('PASS: Concurrent confirmation succeeds only once')

    const verified = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    })

    assert.ok(verified.emailVerifiedAt instanceof Date)

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId },
      }),
      0
    )

    console.log('PASS: Verification persisted and token consumed')

    const replay = await confirmEmailVerification(
      userId,
      second.token
    )

    assert.equal(replay.status, 'INVALID_TOKEN')

    console.log('PASS: Token replay prevented')

    const afterVerified = await issueEmailVerification(userId)

    assert.equal(
      afterVerified.status,
      'ALREADY_VERIFIED'
    )

    console.log('PASS: Verified account cannot request new token')

    const outsiderState = await prisma.user.findUniqueOrThrow({
      where: { id: outsider.id },
      select: { emailVerifiedAt: true },
    })

    assert.equal(outsiderState.emailVerifiedAt, null)

    console.log('PASS: Other account remains unchanged')
  } finally {
    try {
      if (fixtures) {
        await fixtures.cleanup()
      }
    } finally {
      await prisma.$disconnect()
    }
  }
})
