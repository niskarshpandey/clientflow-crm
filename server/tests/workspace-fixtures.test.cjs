const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createFixtureSession
} = require('./helpers/workspace-fixtures.cjs')

test('Secure workspace fixture lifecycle', async () => {
  const fixtures = await createFixtureSession()

  try {
    const admin = await fixtures.createUser('admin')
    const subadmin = await fixtures.createUser('subadmin')
    const user = await fixtures.createUser('user')
    const outsider = await fixtures.createUser('outsider')

    const workspace = await fixtures.createWorkspace(
      admin,
      `Fixture Workspace ${fixtures.runId.slice(0, 8)}`
    )

    await fixtures.addMember(
      workspace.id,
      subadmin.id,
      'SUB_ADMIN'
    )

    await fixtures.addMember(
      workspace.id,
      user.id,
      'USER'
    )

    async function request(account, method = 'GET', data) {
      const response = await fetch(
        `http://localhost:5001/api/workspaces/${workspace.id}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${account.token}`,
            'Content-Type': 'application/json'
          },
          body: data === undefined
            ? undefined
            : JSON.stringify(data),
          signal: AbortSignal.timeout(10000)
        }
      )

      return {
        status: response.status,
        body: await response.json()
      }
    }

    for (const [account, role] of [
      [admin, 'ADMIN'],
      [subadmin, 'SUB_ADMIN'],
      [user, 'USER']
    ]) {
      const result = await request(account)

      assert.equal(result.status, 200)
      assert.equal(result.body.data.role, role)

      console.log(`PASS: ${role} fixture verified`)
    }

    assert.equal(
      (await request(outsider)).status,
      404
    )

    console.log('PASS: Outsider isolation')

    for (const account of [subadmin, user]) {
      const result = await request(
        account,
        'PATCH',
        { name: 'Unauthorized Rename' }
      )

      assert.equal(result.status, 403)
    }

    console.log('PASS: Unauthorized rename blocked')

    const updatedName = 'Authorized Fixture Rename'

    const renamed = await request(
      admin,
      'PATCH',
      { name: updatedName }
    )

    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.data.name, updatedName)

    const persisted = await request(user)

    assert.equal(persisted.body.data.name, updatedName)

    console.log('PASS: Authorized rename persisted')

    await assert.rejects(
      fixtures.addMember(
        workspace.id,
        outsider.id,
        'ADMIN'
      )
    )

    console.log('PASS: Fixture role guard')

    await assert.rejects(
      fixtures.addMember(
        'untracked-workspace',
        outsider.id,
        'USER'
      )
    )

    console.log('PASS: Fixture workspace guard')

    const trackingName = `Tracking Guard ${fixtures.runId}`

    fixtures.expectWorkspace(admin, trackingName)

    assert.throws(() => {
      fixtures.expectWorkspace(admin, trackingName)
    })

    await assert.rejects(
      fixtures.trackWorkspace(
        outsider,
        workspace.id,
        trackingName
      )
    )

    await assert.rejects(
      fixtures.trackWorkspace(
        admin,
        workspace.id,
        trackingName
      ),
      /Workspace tracking ownership verification failed/
    )

    await assert.rejects(
      fixtures.trackWorkspace(
        admin,
        workspace.id,
        'Unexpected Workspace'
      )
    )

    console.log('PASS: Duplicate expectation rejected')
    console.log('PASS: Incorrect tracking owner rejected')
    console.log('PASS: Incorrect workspace identity rejected')
    console.log('PASS: Unexpected workspace name rejected')

    // Bypass fixture tracking to simulate a lost
    // workspace creation response.
    const recoveryName = `Recovery ${fixtures.runId}`

    fixtures.expectWorkspace(admin, recoveryName)

    const untracked = await fetch(
      'http://localhost:5001/api/workspaces',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${admin.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: recoveryName
        }),
        signal: AbortSignal.timeout(10000)
      }
    )

    assert.equal(untracked.status, 201)

    const recoveredWorkspace = (await untracked.json()).data

    assert.equal(typeof recoveredWorkspace.id, 'string')

    console.log('PASS: Untracked workspace fixture created')

  } finally {
    await fixtures.cleanup()
  }

  // Repeated cleanup must be harmless.
  await fixtures.cleanup()

  console.log('PASS: Repeated cleanup safe')
})
