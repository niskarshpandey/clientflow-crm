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
  getMailSender,
  MailUnavailableError,
} = require('../dist/modules/mail/mail.service.js')

const {
  buildVerificationEmail,
  requestVerificationEmail,
} = require('../dist/modules/auth/email-verification-delivery.js')

const {
  confirmEmailVerification,
} = require('../dist/modules/auth/email-verification.service.js')

const {
  generateVerificationToken,
  hashVerificationToken,
} = require('../dist/modules/auth/email-verification-token.js')

const {
  createFixtureSession,
} = require('./helpers/workspace-fixtures.cjs')

test('SMTP transport is blocked in test environment', () => {
  assert.throws(
    () => getMailSender(),
    MailUnavailableError
  )
})

test('Verification email uses secure fragment link', () => {
  const token = generateVerificationToken().token

  const message = buildVerificationEmail(
    'verification@example.com',
    token
  )

  assert.equal(message.to, 'verification@example.com')
  assert.match(message.subject, /verify/i)

  const link = message.text
    .split('\n')
    .find(line => line.startsWith('http'))

  assert.ok(link)

  const url = new URL(link)

  assert.equal(
    url.origin,
    new URL(config.CLIENT_URL).origin
  )

  assert.equal(url.pathname, '/verify-email')
  assert.equal(url.search, '')

  assert.equal(
    new URLSearchParams(url.hash.slice(1)).get('token'),
    token
  )

  assert.ok(message.html.includes(link))
  assert.match(message.text, /24 hours/)

  assert.throws(() =>
    buildVerificationEmail(
      'verification@example.com',
      'invalid-token'
    )
  )
})

test('Verification email delivery lifecycle', async () => {
  let fixtures

  try {
    const identity = await prisma.$queryRaw`
      SELECT current_database() AS database,
             current_user AS username
    `

    assert.equal(identity[0].database, 'clientflow_test_db')
    assert.equal(identity[0].username, 'clientflow_test_app')

    fixtures = await createFixtureSession()

    const account = await fixtures.createUser('mail-success')
    const failure = await fixtures.createUser('mail-failure')

    const unavailable = await requestVerificationEmail(
      account.id
    )

    assert.equal(
      unavailable.status,
      'DELIVERY_UNAVAILABLE'
    )

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId: account.id },
      }),
      0
    )

    console.log('PASS: Unavailable transport creates no token')

    const messages = []

    const sender = async message => {
      messages.push(message)
    }

    const results = await Promise.all(
      Array.from(
        { length: 5 },
        () => requestVerificationEmail(account.id, sender)
      )
    )

    assert.equal(
      results.filter(r => r.status === 'SENT').length,
      1
    )

    assert.equal(
      results.filter(r => r.status === 'COOLDOWN').length,
      4
    )

    assert.equal(messages.length, 1)
    assert.equal(messages[0].to, account.email)

    console.log('PASS: Concurrent requests send only one email')

    const sent = results.find(r => r.status === 'SENT')

    assert.deepEqual(
      Object.keys(sent).sort(),
      ['expiresAt', 'status']
    )

    const link = messages[0].text
      .split('\n')
      .find(line => line.startsWith('http'))

    const token = new URLSearchParams(
      new URL(link).hash.slice(1)
    ).get('token')

    assert.ok(token)

    const stored = await prisma.emailVerificationToken
      .findUniqueOrThrow({
        where: { userId: account.id },
      })

    assert.equal(
      stored.tokenHash,
      hashVerificationToken(token)
    )

    console.log('PASS: Raw token excluded from delivery result')

    const confirmed = await confirmEmailVerification(
      account.id,
      token
    )

    assert.equal(confirmed.status, 'VERIFIED')

    const alreadyVerified = await requestVerificationEmail(
      account.id,
      sender
    )

    assert.equal(
      alreadyVerified.status,
      'ALREADY_VERIFIED'
    )

    assert.equal(messages.length, 1)

    console.log('PASS: Delivered token verifies account')

    const verifiedWithoutTransport =
      await requestVerificationEmail(account.id)

    assert.equal(
      verifiedWithoutTransport.status,
      'ALREADY_VERIFIED'
    )

    assert.equal(
      await prisma.emailVerificationToken.count({
        where: { userId: account.id },
      }),
      0
    )

    const missingAccount = await requestVerificationEmail(
      require('node:crypto').randomUUID()
    )

    assert.equal(missingAccount.status, 'NOT_FOUND')

    console.log('PASS: Verified account does not require SMTP')
    console.log('PASS: Verified account creates no new token')
    console.log('PASS: Missing account handled correctly')

    const failed = await requestVerificationEmail(
      failure.id,
      async () => {
        throw new Error('Simulated transport failure')
      }
    )

    assert.deepEqual(failed, {
      status: 'DELIVERY_FAILED',
    })

    const retry = await requestVerificationEmail(
      failure.id,
      sender
    )

    assert.equal(retry.status, 'COOLDOWN')

    const unverified = await prisma.user.findUniqueOrThrow({
      where: { id: failure.id },
      select: { emailVerifiedAt: true },
    })

    assert.equal(unverified.emailVerifiedAt, null)

    console.log('PASS: Failed delivery preserves cooldown')
    console.log('PASS: Failed delivery does not verify account')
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
