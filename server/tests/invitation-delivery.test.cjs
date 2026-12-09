const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')

const config = parse(readFileSync('.env.test'))

assert.equal(config.NODE_ENV, 'test')
assert.equal(config.PORT, '5001')

Object.assign(process.env, config)

const { assertTestDatabase } = require('../dist/config/test-database.js')

assertTestDatabase(config.DATABASE_URL)

const {
  buildInvitationEmail,
  createAndDeliverInvitation
} = require('../dist/modules/workspaces/invitation-delivery.service.js')

const {
  sendInvitation
} = require('../dist/modules/workspaces/invitation-delivery.controller.js')

const token = 'a'.repeat(64)

test('Invitation email has a secure fragment link', () => {
  const message = buildInvitationEmail(
    'employee@example.com',
    'Demo Workspace',
    'USER',
    token
  )

  assert.equal(message.to, 'employee@example.com')

  const expected = new URL(
    '/accept-invitation',
    config.CLIENT_URL
  )

  expected.hash = new URLSearchParams({ token }).toString()

  assert.ok(message.text.includes(expected.toString()))
  assert.ok(message.html.includes(expected.toString()))
  assert.equal(expected.search, '')
  assert.ok(message.text.includes('48 hours'))
  assert.ok(message.text.includes('Team Member'))

  console.log('PASS: Secure invitation link')
})

test('Workspace name is safely escaped', () => {
  const name = '<img src=x onerror=alert(1)>'

  const message = buildInvitationEmail(
    'employee@example.com',
    name,
    'SUB_ADMIN',
    token
  )

  assert.ok(!message.html.includes(name))
  assert.ok(message.html.includes('&lt;img'))
  assert.ok(message.html.includes('Sub Administrator'))

  console.log('PASS: HTML injection protection')
})

test('Invalid tokens and roles are rejected', () => {
  for (const invalid of ['', 'invalid', 'A'.repeat(64)]) {
    assert.throws(() => buildInvitationEmail(
      'employee@example.com',
      'Demo',
      'USER',
      invalid
    ))
  }

  assert.throws(() => buildInvitationEmail(
    'employee@example.com',
    'Demo',
    'ADMIN',
    token
  ))

  console.log('PASS: Invalid token and role protection')
})

test('Real SMTP delivery is disabled in test environment', async () => {
  const result = await createAndDeliverInvitation(
    'unused-user',
    'unused-workspace',
    {
      email: 'employee@example.com',
      role: 'USER'
    }
  )

  assert.deepEqual(result, {
    status: 'DELIVERY_UNAVAILABLE'
  })

  console.log('PASS: No real SMTP delivery during tests')
})

function mockResponse() {
  return {
    locals: {
      userId: 'unused-user',
      workspaceId: 'unused-workspace'
    },
    headers: {},
    statusCode: 200,
    body: null,

    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },

    status(code) {
      this.statusCode = code
      return this
    },

    json(body) {
      this.body = body
      return this
    }
  }
}

test('Delivery controller rejects malformed payloads', async () => {
  for (const body of [
    {},
    { email: 'invalid', role: 'USER' },
    { email: 'employee@example.com', role: 'ADMIN' },
    {
      email: 'employee@example.com',
      role: 'USER',
      unexpected: true
    }
  ]) {
    const res = mockResponse()

    await sendInvitation(
      { body },
      res,
      error => { throw error }
    )

    assert.equal(res.statusCode, 400)
    assert.equal(res.body.code, 'INVALID_PAYLOAD')
    assert.equal(res.headers['cache-control'], 'no-store')
  }

  console.log('PASS: Strict delivery request validation')
})

test('Unavailable delivery returns safe HTTP 503', async () => {
  const res = mockResponse()

  await sendInvitation(
    {
      body: {
        email: 'employee@example.com',
        role: 'USER'
      }
    },
    res,
    error => { throw error }
  )

  assert.equal(res.statusCode, 503)
  assert.equal(res.body.code, 'DELIVERY_UNAVAILABLE')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.ok(!JSON.stringify(res.body).includes(token))
  assert.ok(!Object.hasOwn(res.body, 'data'))

  console.log('PASS: Safe unavailable delivery response')
})
