const test = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')

const {
  createFixtureSession
} = require('./helpers/workspace-fixtures.cjs')

const BASE = 'http://localhost:5001/api'

async function request(method, path, account, data) {
  const headers = {
    Authorization: 'Bearer ' + account.token
  }

  if (data !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: data === undefined
      ? undefined
      : JSON.stringify(data),
    signal: AbortSignal.timeout(15000)
  })

  return {
    status: response.status,
    body: await response.json(),
    headers: response.headers
  }
}

function accept(account, token) {
  return request(
    'POST',
    '/workspaces/invitations/accept',
    account,
    { token }
  )
}

async function invite(fixtures, sender, workspace, recipient, role) {
  const result = await fixtures.createInvitation(
    sender,
    workspace.id,
    recipient,
    role
  )

  assert.equal(result.status, 201)
  assert.match(result.body.data.token, /^[a-f0-9]{64}$/)

  return result.body.data
}

test('Cancelled invitations and existing membership protection', async () => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')
    const cancelled = await fixtures.createUser('cancelled')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Advanced Security ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)
    await fixtures.verifyEmail(cancelled)

    const cancelledInvite = await invite(
      fixtures,
      admin,
      workspace,
      cancelled,
      'USER'
    )

    const cancellation = await request(
      'DELETE',
      '/workspaces/' + workspace.id +
        '/invitations/' + cancelledInvite.id,
      admin
    )

    assert.equal(cancellation.status, 200)

    const rejected = await accept(
      cancelled,
      cancelledInvite.token
    )

    assert.equal(rejected.status, 400)
    assert.equal(rejected.body.code, 'INVALID_INVITATION')

    console.log('PASS: Manually cancelled invitation rejected')

    const cancelledAccess = await request(
      'GET',
      '/workspaces/' + workspace.id,
      cancelled
    )

    assert.equal(cancelledAccess.status, 404)

    console.log('PASS: Cancelled recipient cannot access workspace')

    const employeeInvite = await invite(
      fixtures,
      admin,
      workspace,
      employee,
      'SUB_ADMIN'
    )

    await fixtures.addMember(
      workspace.id,
      employee.id,
      'USER'
    )

    const existing = await accept(
      employee,
      employeeInvite.token
    )

    assert.equal(existing.status, 409)
    assert.equal(existing.body.code, 'ALREADY_MEMBER')

    console.log('PASS: Existing membership protected')

    const access = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(access.status, 200)
    assert.equal(access.body.data.role, 'USER')

    console.log('PASS: Invitation cannot overwrite existing role')

    const members = await request(
      'GET',
      '/workspaces/' + workspace.id + '/members',
      admin
    )

    assert.equal(members.status, 200)

    const matching = members.body.data.items.filter(
      item => item.userId === employee.id
    )

    assert.equal(matching.length, 1)
    assert.equal(matching[0].role, 'USER')

    console.log('PASS: Duplicate membership prevented')

    const invitations = await request(
      'GET',
      '/workspaces/' + workspace.id + '/invitations',
      admin
    )

    assert.equal(invitations.status, 200)

    const items = invitations.body.data.items

    assert.equal(
      items.find(i => i.id === cancelledInvite.id).status,
      'CANCELLED'
    )

    assert.equal(
      items.find(i => i.id === employeeInvite.id).status,
      'PENDING'
    )

    console.log('PASS: Invitation lifecycle state preserved')

  } finally {
    await fixtures.cleanup()
  }
})

test('Acceptance rate limit and account isolation', async () => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const limited = await fixtures.createUser('limited')
    const independent = await fixtures.createUser('independent')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Rate Limit Test ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(limited)
    await fixtures.verifyEmail(independent)

    const limitedInvite = await invite(
      fixtures,
      admin,
      workspace,
      limited,
      'USER'
    )

    const independentInvite = await invite(
      fixtures,
      admin,
      workspace,
      independent,
      'USER'
    )

    for (let i = 0; i < 20; i++) {
      const response = await accept(
        limited,
        randomBytes(32).toString('hex')
      )

      assert.equal(
        response.status,
        400,
        'Unexpected status on attempt ' + (i + 1)
      )

      assert.equal(
        response.body.code,
        'INVALID_INVITATION'
      )
    }

    console.log('PASS: First 20 invalid attempts processed')

    const blocked = await accept(
      limited,
      limitedInvite.token
    )

    assert.equal(blocked.status, 429)
    assert.equal(blocked.body.code, 'RATE_LIMITED')

    assert.equal(
      blocked.headers.get('cache-control'),
      'no-store'
    )

    const retryAfter = Number(
      blocked.headers.get('retry-after')
    )

    assert.ok(
      Number.isFinite(retryAfter) &&
      retryAfter > 0 &&
      retryAfter <= 900
    )

    console.log('PASS: Attempt 21 blocked by rate limiter')
    console.log('PASS: Retry-After header validated')

    const limitedAccess = await request(
      'GET',
      '/workspaces/' + workspace.id,
      limited
    )

    assert.equal(limitedAccess.status, 404)

    console.log('PASS: Rate-limited request created no membership')

    const accepted = await accept(
      independent,
      independentInvite.token
    )

    assert.equal(accepted.status, 200)
    assert.equal(
      accepted.body.data.userId,
      independent.id
    )

    console.log('PASS: Independent account remains unaffected')

    const invitations = await request(
      'GET',
      '/workspaces/' + workspace.id + '/invitations',
      admin
    )

    assert.equal(invitations.status, 200)

    const items = invitations.body.data.items

    assert.equal(
      items.find(i => i.id === limitedInvite.id).status,
      'PENDING'
    )

    assert.equal(
      items.find(i => i.id === independentInvite.id).status,
      'ACCEPTED'
    )

    console.log('PASS: Rate limiting preserves invitation state')

  } finally {
    await fixtures.cleanup()
  }
})
