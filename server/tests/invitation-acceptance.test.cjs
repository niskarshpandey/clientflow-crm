const test = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')

const {
  createFixtureSession
} = require('./helpers/workspace-fixtures.cjs')

const BASE = 'http://localhost:5001/api'

async function request(method, path, account, data) {
  const headers = {}

  if (account) {
    headers.Authorization = 'Bearer ' + account.token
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

test('Secure invitation acceptance lifecycle', async () => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')
    const manager = await fixtures.createUser('manager')
    const outsider = await fixtures.createUser('outsider')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Acceptance Test ' + fixtures.runId
    )

    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(outsider)
    await fixtures.verifyEmail(manager)

    const invitation = await fixtures.createInvitation(
      admin,
      workspace.id,
      employee,
      'USER'
    )

    assert.equal(invitation.status, 201)

    const token =
      invitation.body.data?.token ??
      invitation.body.token

    assert.equal(typeof token, 'string')
    assert.match(token, /^[a-f0-9]{64}$/)

    console.log('PASS: Secure invitation created')

    const anonymous = await accept(null, token)

    assert.equal(anonymous.status, 401)

    console.log('PASS: Unauthenticated acceptance blocked')

    const invalidSession = await accept(
      { token: 'invalid-jwt' },
      token
    )

    assert.equal(invalidSession.status, 401)

    console.log('PASS: Invalid JWT blocked')

    const malformed = await accept(outsider, 'invalid')

    assert.equal(malformed.status, 400)

    console.log('PASS: Malformed invitation blocked')

    const unknown = await accept(
      outsider,
      randomBytes(32).toString('hex')
    )

    assert.equal(unknown.status, 400)

    console.log('PASS: Unknown invitation blocked')

    const unverified = await accept(employee, token)

    assert.equal(unverified.status, 403)
    assert.equal(
      unverified.body.code,
      'EMAIL_NOT_VERIFIED'
    )

    console.log('PASS: Unverified recipient blocked')

    const wrongAccount = await accept(outsider, token)

    assert.equal(wrongAccount.status, 400)

    console.log('PASS: Wrong email account blocked')

    const before = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(before.status, 404)

    console.log('PASS: Workspace inaccessible before acceptance')

    await fixtures.verifyEmail(employee)

    const accepted = await accept(employee, token)

    assert.equal(accepted.status, 200)
    assert.equal(
      accepted.body.code,
      'INVITATION_ACCEPTED'
    )

    assert.equal(accepted.body.data.userId, employee.id)
    assert.equal(accepted.body.data.workspaceId, workspace.id)
    assert.equal(accepted.body.data.role, 'USER')

    assert.equal(
      accepted.headers.get('cache-control'),
      'no-store'
    )

    console.log('PASS: Verified USER invitation accepted')

    const membership = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(membership.status, 200)
    assert.equal(membership.body.data.role, 'USER')

    console.log('PASS: Membership persisted')

    const replay = await accept(employee, token)

    assert.equal(replay.status, 400)

    console.log('PASS: Invitation token replay blocked')

    const outsiderAccess = await request(
      'GET',
      '/workspaces/' + workspace.id,
      outsider
    )

    assert.equal(outsiderAccess.status, 404)

    console.log('PASS: Outsider isolation preserved')

    const managerInvitation =
      await fixtures.createInvitation(
        admin,
        workspace.id,
        manager,
        'SUB_ADMIN'
      )

    assert.equal(managerInvitation.status, 201)

    const managerToken =
      managerInvitation.body.data?.token ??
      managerInvitation.body.token

    assert.equal(typeof managerToken, 'string')
    assert.match(managerToken, /^[a-f0-9]{64}$/)

    const concurrent = await Promise.all(
      Array.from(
        { length: 5 },
        () => accept(manager, managerToken)
      )
    )

    assert.equal(
      concurrent.filter(r => r.status === 200).length,
      1
    )

    assert.equal(
      concurrent.filter(r => r.status === 400).length,
      4
    )

    const winner = concurrent.find(r => r.status === 200)

    assert.equal(winner.body.data.role, 'SUB_ADMIN')
    assert.equal(winner.body.data.userId, manager.id)
    assert.equal(winner.body.data.workspaceId, workspace.id)

    console.log('PASS: Concurrent acceptance allowed exactly once')

    const managerMembership = await request(
      'GET',
      '/workspaces/' + workspace.id,
      manager
    )

    assert.equal(managerMembership.status, 200)
    assert.equal(
      managerMembership.body.data.role,
      'SUB_ADMIN'
    )

    console.log('PASS: SUB_ADMIN membership persisted')

    const employeeMembership = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(employeeMembership.status, 200)
    assert.equal(employeeMembership.body.data.role, 'USER')

    console.log('PASS: Existing employee role preserved')

  } finally {
    await fixtures.cleanup()
  }

  console.log('PASS: Invitation fixture lifecycle completed')
})
