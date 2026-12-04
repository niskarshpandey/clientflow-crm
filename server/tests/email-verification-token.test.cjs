const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')

const {
  generateVerificationToken,
  hashVerificationToken,
  isValidVerificationToken,
  EMAIL_VERIFICATION_TTL_MS,
  EMAIL_VERIFICATION_RESEND_MS,
} = require('../dist/modules/auth/email-verification-token.js')

test('Verification token contains 256 random bits', () => {
  const result = generateVerificationToken()

  assert.match(result.token, /^[0-9a-f]{64}$/)
  assert.equal(Buffer.from(result.token, 'hex').length, 32)
})

test('Verification token uses SHA-256 hashing', () => {
  const result = generateVerificationToken()

  const expected = createHash('sha256')
    .update(result.token, 'utf8')
    .digest('hex')

  assert.equal(result.tokenHash, expected)
  assert.notEqual(result.token, result.tokenHash)
})

test('Verification token hashing is deterministic', () => {
  const { token } = generateVerificationToken()

  assert.equal(
    hashVerificationToken(token),
    hashVerificationToken(token)
  )
})

test('Verification tokens are unique in sample', () => {
  const tokens = new Set()
  const hashes = new Set()

  for (let i = 0; i < 1000; i++) {
    const result = generateVerificationToken()
    tokens.add(result.token)
    hashes.add(result.tokenHash)
  }

  assert.equal(tokens.size, 1000)
  assert.equal(hashes.size, 1000)
})

test('Verification expires after exactly 24 hours', () => {
  const now = new Date('2026-12-04T00:00:00.000Z')
  const result = generateVerificationToken(now)

  assert.equal(
    result.expiresAt.getTime() - result.createdAt.getTime(),
    86400000
  )

  assert.equal(EMAIL_VERIFICATION_TTL_MS, 86400000)
  assert.equal(result.createdAt.getTime(), now.getTime())
})

test('Invalid verification token formats are rejected', () => {
  const invalid = [
    null,
    undefined,
    123,
    '',
    'a'.repeat(63),
    'a'.repeat(65),
    'A'.repeat(64),
    'g'.repeat(64),
    'a'.repeat(64) + '\n',
  ]

  for (const value of invalid) {
    assert.equal(isValidVerificationToken(value), false)
    assert.throws(() => hashVerificationToken(value))
  }

  assert.equal(
    isValidVerificationToken('a'.repeat(64)),
    true
  )
})

test('Verification resend cooldown is 60 seconds', () => {
  assert.equal(EMAIL_VERIFICATION_RESEND_MS, 60000)
})

test('Invalid verification timestamp is rejected', () => {
  assert.throws(() => {
    generateVerificationToken(new Date('invalid'))
  })
})
