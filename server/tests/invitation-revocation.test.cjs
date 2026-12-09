const test = require('node:test')
const assert = require('node:assert/strict')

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
    body: await response.json()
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

async function invite(fixtures, sender, workspace, recipient) {
  const result = await fixtures.createInvitation(
    sender,
    workspace.id,
    recipient,
    'USER'
  )

  assert.equal(result.status, 201)
  assert.match(result.body.data.token, /^[a-f0-9]{64}$/)

  return result.body.data
}

async function findMember(admin, workspace, account) {
  const result = await request(
    'GET',
    '/workspaces/' + workspace.id + '/members',
    admin
  )

  assert.equal(result.status, 200)
  assert.ok(Array.isArray(result.body.data.items))

  const member = result.body.data.items.find(
    item => item.userId === account.id
  )

  assert.ok(member, 'Expected membership missing')

  return member
}

async function updateRole(admin, workspace, member, role) {
  const result = await request(
    'PATCH',
    '/workspaces/' + workspace.id +
      '/members/' + member.id + '/role',
    admin,
    { role }
  )

  assert.equal(result.status, 200)

  return result
}

async function listInvitations(admin, workspace) {
  const result = await request(
    'GET',
    '/workspaces/' + workspace.id + '/invitations',
    admin
  )

  assert.equal(result.status, 200)
  assert.ok(Array.isArray(result.body.data.items))

  return result.body.data.items
}

test('Administrator revocation and business continuity', async () => {
  const fixtures = await createFixtureSession()

  try {
    const owner = await fixtures.createUser('owner')
    const admin = await fixtures.createUser('second-admin')
    const employee = await fixtures.createUser('employee')
    const pending = await fixtures.createUser('pending')
    const removal = await fixtures.createUser('removal')
    const unaffected = await fixtures.createUser('unaffected')

    const workspace = await fixtures.createWorkspace(
      owner,
      'Revocation Test ' + fixtures.runId
    )

    for (const account of [
      owner, admin, employee, pending, removal, unaffected
    ]) {
      await fixtures.verifyEmail(account)
    }

    await fixtures.addMember(
      workspace.id,
      admin.id,
      'SUB_ADMIN'
    )

    const adminMember = await findMember(
      owner, workspace, admin
    )

    await updateRole(
      owner, workspace, adminMember, 'ADMIN'
    )

    console.log('PASS: Second administrator established')

    const employeeInvite = await invite(
      fixtures, admin, workspace, employee
    )

    const joined = await accept(
      employee, employeeInvite.token
    )

    assert.equal(joined.status, 200)

    console.log('PASS: Existing employee joined')

    const pendingInvite = await invite(
      fixtures, admin, workspace, pending
    )

    const ownerInvite = await invite(
      fixtures, owner, workspace, unaffected
    )

    await updateRole(
      owner, workspace, adminMember, 'SUB_ADMIN'
    )

    let invitations = await listInvitations(
      owner, workspace
    )

    assert.equal(
      invitations.find(i => i.id === pendingInvite.id).status,
      'CANCELLED'
    )

    console.log('PASS: Demotion cancelled pending invitation')

    assert.equal(
      invitations.find(i => i.id === ownerInvite.id).status,
      'PENDING'
    )

    console.log('PASS: Other administrator invitation preserved')

    const rejected = await accept(
      pending, pendingInvite.token
    )

    assert.equal(rejected.status, 400)

    console.log('PASS: Revoked invitation cannot be accepted')

    const existing = await findMember(
      owner, workspace, employee
    )

    assert.equal(existing.role, 'USER')

    const employeeAccess = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(employeeAccess.status, 200)

    console.log('PASS: Existing employee access preserved')

    await updateRole(
      owner, workspace, adminMember, 'ADMIN'
    )

    const replay = await accept(
      pending, pendingInvite.token
    )

    assert.equal(replay.status, 400)

    console.log('PASS: Repromotion cannot reactivate invitation')

    const removalInvite = await invite(
      fixtures, admin, workspace, removal
    )

    const removed = await request(
      'DELETE',
      '/workspaces/' + workspace.id +
        '/members/' + adminMember.id,
      owner
    )

    assert.equal(removed.status, 200)

    console.log('PASS: Administrator removed')

    invitations = await listInvitations(
      owner, workspace
    )

    assert.equal(
      invitations.find(i => i.id === removalInvite.id).status,
      'CANCELLED'
    )

    assert.equal(
      invitations.find(i => i.id === employeeInvite.id).status,
      'ACCEPTED'
    )

    console.log('PASS: Removal revoked pending invitations')
    console.log('PASS: Accepted invitation history preserved')

    const removedAccess = await request(
      'GET',
      '/workspaces/' + workspace.id,
      admin
    )

    assert.equal(removedAccess.status, 404)

    console.log('PASS: Removed administrator access blocked')

    const removalRejected = await accept(
      removal, removalInvite.token
    )

    assert.equal(removalRejected.status, 400)

    console.log('PASS: Removed administrator invitation rejected')

    const unaffectedResult = await accept(
      unaffected, ownerInvite.token
    )

    assert.equal(unaffectedResult.status, 200)

    console.log('PASS: Other administrator invitation still works')

    const employeeAfter = await findMember(
      owner, workspace, employee
    )

    assert.equal(employeeAfter.id, existing.id)
    assert.equal(employeeAfter.role, 'USER')

    const ownerMember = await findMember(
      owner, workspace, owner
    )

    const lastAdminRemoval = await request(
      'DELETE',
      '/workspaces/' + workspace.id +
        '/members/' + ownerMember.id,
      owner
    )

    assert.equal(lastAdminRemoval.status, 409)

    console.log('PASS: Last administrator removal blocked')

    const finalAccess = await request(
      'GET',
      '/workspaces/' + workspace.id,
      employee
    )

    assert.equal(finalAccess.status, 200)

    console.log('PASS: Existing employee access remains intact')

  } finally {
    await fixtures.cleanup()
  }
})
