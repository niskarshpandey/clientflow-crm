const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')

const {
  generateInvitationToken,
  hashInvitationToken,
  INVITATION_EXPIRY_MS
} = require('../dist/modules/workspaces/invitation-token.js')

const {
  createInvitationSchema,
  acceptInvitationSchema,
  invitationIdSchema
} = require('../dist/modules/workspaces/invitation.validation.js')

test('Invitation token uses 32 random bytes', () => {
  const result = generateInvitationToken()

  assert.match(result.token, /^[a-f0-9]{64}$/)
  assert.match(result.tokenHash, /^[a-f0-9]{64}$/)
  assert.notEqual(result.token, result.tokenHash)
})

test('Invitation token hashing is deterministic', () => {
  const result = generateInvitationToken()

  const expected = createHash('sha256')
    .update(result.token, 'utf8')
    .digest('hex')

  assert.equal(result.tokenHash, expected)

  assert.equal(
    hashInvitationToken(result.token),
    expected
  )
})

test('Generated invitation tokens are unique in sample', () => {
  const tokens = new Set()

  for (let i = 0; i < 1000; i++) {
    tokens.add(generateInvitationToken().token)
  }

  assert.equal(tokens.size, 1000)
})

test('Invitation expires after exactly 48 hours', () => {
  const now = new Date('2026-12-03T00:00:00Z')

  const result = generateInvitationToken(now)

  assert.equal(
    INVITATION_EXPIRY_MS,
    48 * 60 * 60 * 1000
  )

  assert.equal(
    result.expiresAt.getTime() - now.getTime(),
    INVITATION_EXPIRY_MS
  )

  assert.equal(
    result.expiresAt.toISOString(),
    '2026-12-05T00:00:00.000Z'
  )
})

test('Invitation email is normalized', () => {
  const result = createInvitationSchema.parse({
    email: '  Employee@Example.COM  ',
    role: 'USER'
  })

  assert.equal(result.email, 'employee@example.com')
})

test('Only permitted invitation roles are accepted', () => {
  for (const role of ['USER', 'SUB_ADMIN']) {
    assert.equal(
      createInvitationSchema.safeParse({
        email: 'employee@example.com',
        role
      }).success,
      true
    )
  }

  for (const role of [
    'ADMIN', 'SUPER_ADMIN', 'OWNER', 'admin', null
  ]) {
    assert.equal(
      createInvitationSchema.safeParse({
        email: 'employee@example.com',
        role
      }).success,
      false
    )
  }
})

test('Invalid invitation payloads are rejected', () => {
  for (const payload of [
    {},
    { email: '', role: 'USER' },
    { email: 'invalid-email', role: 'USER' },
    { email: 'a'.repeat(255), role: 'USER' },
    {
      email: 'employee@example.com',
      role: 'USER',
      workspaceId: 'injected'
    },
    {
      email: 'employee@example.com',
      role: 'USER',
      status: 'ACCEPTED'
    }
  ]) {
    assert.equal(
      createInvitationSchema.safeParse(payload).success,
      false
    )
  }
})

test('Acceptance requires a valid token format', () => {
  const { token } = generateInvitationToken()

  assert.equal(
    acceptInvitationSchema.safeParse({ token }).success,
    true
  )

  for (const invalid of [
    '', 'abc', 'a'.repeat(63),
    'a'.repeat(65), 'g'.repeat(64),
    null, 123
  ]) {
    assert.equal(
      acceptInvitationSchema.safeParse({
        token: invalid
      }).success,
      false
    )
  }

  assert.equal(
    acceptInvitationSchema.safeParse({
      token,
      role: 'ADMIN'
    }).success,
    false
  )
})

test('Invitation IDs must be valid UUIDs', () => {
  const { randomUUID } = require('node:crypto')

  assert.equal(
    invitationIdSchema.safeParse(randomUUID()).success,
    true
  )

  assert.equal(
    invitationIdSchema.safeParse('invalid-id').success,
    false
  )
})
