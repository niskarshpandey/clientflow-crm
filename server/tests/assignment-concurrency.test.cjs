const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')

const {
  createFixtureSession
} = require('./helpers/workspace-fixtures.cjs')

const BASE = 'http://localhost:5001/api'

const { withAssignmentRevisions } = require('./helpers/assignment-revisions.cjs')
const request = withAssignmentRevisions(rawRequest)

async function rawRequest(method, path, account, workspaceId, data) {
  const headers = {}

  if (account) {
    headers.Authorization = `Bearer ${account.token}`
  }

  if (workspaceId) {
    headers['X-Workspace-Id'] = workspaceId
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

function expectStatus(result, status, label) {
  assert.equal(
    result.status,
    status,
    `${label}: ${JSON.stringify(result.body)}`
  )

  console.log('PASS: ' + label)
}

test('Assignment concurrency and revocation security', {
  timeout: 120000
}, async () => {
  const env = parse(readFileSync('.env.test'))

  const url = new URL(env.DATABASE_URL)

  assert.equal(env.NODE_ENV, 'test')
  assert.equal(url.pathname, '/clientflow_test_db')
  assert.equal(url.username, 'clientflow_test_app')
  assert(['localhost', '127.0.0.1'].includes(url.hostname))

  const db = new Client({
    connectionString: env.DATABASE_URL
  })

  await db.connect()

  const identity = await db.query(`
    SELECT current_database() AS db,
           current_user AS usr
  `)

  assert.equal(identity.rows[0].db, 'clientflow_test_db')
  assert.equal(identity.rows[0].usr, 'clientflow_test_app')

  const fixtures = await createFixtureSession()

  const resources = []
  const workspaces = []

  async function seedResources(owner, workspace) {
    const clientId = randomUUID()
    const projectId = randomUUID()
    const taskId = randomUUID()

    await db.query('BEGIN')

    try {
      await db.query(`
        INSERT INTO "Client"
          (id, name, "ownerId", "workspaceId",
           "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, NOW(), NOW())
      `, [
        clientId,
        'Assignment Test Client',
        owner.id,
        workspace.id
      ])

      await db.query(`
        INSERT INTO "Project"
          (id, name, "ownerId", "workspaceId",
           "clientId", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
      `, [
        projectId,
        'Assignment Test Project',
        owner.id,
        workspace.id,
        clientId
      ])

      await db.query(`
        INSERT INTO "Task"
          (id, title, "ownerId", "workspaceId",
           "projectId", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
      `, [
        taskId,
        'Assignment Test Task',
        owner.id,
        workspace.id,
        projectId
      ])

      await db.query('COMMIT')

      const result = {
        clientId,
        projectId,
        taskId,
        ownerId: owner.id,
        workspaceId: workspace.id
      }

      resources.push(result)

      return result
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }
  }

  async function cleanupResources() {
    await db.query('BEGIN')

    try {
      for (const resource of resources) {
        for (const [table, id] of [
          ['Task', resource.taskId],
          ['Project', resource.projectId],
          ['Client', resource.clientId]
        ]) {
          const result = await db.query(`
            DELETE FROM "${table}"
            WHERE id = $1
              AND "workspaceId" = $2
              AND "ownerId" = $3
            RETURNING id
          `, [
            id,
            resource.workspaceId,
            resource.ownerId
          ])

          assert.equal(result.rowCount, 1)
        }
      }

      await db.query('COMMIT')

      console.log('PASS: Tracked CRM fixtures removed')
    } catch (error) {
      await db.query('ROLLBACK')
      throw error
    }
  }

  try {
    const admin = await fixtures.createUser('admin')
    const employee = await fixtures.createUser('employee')
    const subadmin = await fixtures.createUser('subadmin')

    const workspace = await fixtures.createWorkspace(
      admin,
      'Assignment A ' + fixtures.runId
    )

    const otherWorkspace = await fixtures.createWorkspace(
      admin,
      'Assignment B ' + fixtures.runId
    )

    workspaces.push(workspace.id, otherWorkspace.id)

    const employeeId = await fixtures.addMember(
      workspace.id, employee.id, 'USER'
    )

    const subadminId = await fixtures.addMember(
      workspace.id, subadmin.id, 'SUB_ADMIN'
    )

    const foreignMemberId = await fixtures.addMember(
      otherWorkspace.id, employee.id, 'USER'
    )

    const first = await seedResources(admin, workspace)
    const second = await seedResources(admin, otherWorkspace)

    for (const [type, resourceId, foreignId] of [
      ['projects', first.projectId, second.projectId],
      ['tasks', first.taskId, second.taskId]
    ]) {
      const path = `/${type}/${resourceId}/assignments`

      let result = await request(
        'GET', path, admin, workspace.id
      )

      expectStatus(result, 200, type + ': initial read')
      assert.deepEqual(result.body.data, [])

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId, subadminId] }
      )

      expectStatus(result, 200, type + ': multiple assignments')
      assert.equal(result.body.data.length, 2)

      result = await request(
        'GET', path, admin, workspace.id
      )

      expectStatus(result, 200, type + ': read assignments')

      assert.deepEqual(
        result.body.data.map(row => row.memberId).sort(),
        [employeeId, subadminId].sort()
      )

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId, employeeId] }
      )

      expectStatus(result, 400, type + ': duplicate rejected')

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: ['invalid-id'] }
      )

      expectStatus(result, 400, type + ': invalid UUID rejected')

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [randomUUID()] }
      )

      expectStatus(result, 400, type + ': unknown member rejected')

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [foreignMemberId] }
      )

      expectStatus(result, 400, type + ': foreign member rejected')

      result = await request(
        'GET',
        `/${type}/${foreignId}/assignments`,
        admin,
        workspace.id
      )

      expectStatus(result, 404, type + ': foreign resource rejected')

      for (const actor of [employee]) {
        result = await request(
          'GET', path, actor, workspace.id
        )

        expectStatus(result, 403, type + ': restricted read')

        result = await request(
          'PUT', path, actor, workspace.id,
          { memberIds: [] }
        )

        expectStatus(result, 403, type + ': restricted write')
      }

      result = await request(
        'GET', path, null, workspace.id
      )

      expectStatus(result, 401, type + ': anonymous request')

      result = await request(
        'GET', path, subadmin, workspace.id
      )

      expectStatus(result, 200, type + ': scoped admin read')

      result = await request(
        'PUT', path, subadmin, workspace.id,
        { memberIds: [subadminId] }
      )

      expectStatus(result, 403, type + ': privileged assignment rejected')

      result = await request(
        'PUT', path, subadmin, workspace.id,
        { memberIds: [foreignMemberId] }
      )

      expectStatus(result, 400, type + ': scoped foreign member rejected')

      result = await request(
        'PUT', path, subadmin, workspace.id,
        { memberIds: [] }
      )

      expectStatus(result, 200, type + ': scoped employee removal')

      assert.deepEqual(
        result.body.data.map(row => row.memberId),
        [subadminId]
      )

      result = await request(
        'PUT', path, subadmin, workspace.id,
        { memberIds: [employeeId] }
      )

      expectStatus(result, 200, type + ': scoped employee assignment')

      assert.deepEqual(
        result.body.data.map(row => row.memberId).sort(),
        [employeeId, subadminId].sort()
      )

      result = await request(
        'GET',
        `/${type}/${foreignId}/assignments`,
        subadmin,
        workspace.id
      )

      expectStatus(result, 403, type + ': out-of-scope resource rejected')

      result = await request(
        'PUT',
        `/${type}/${foreignId}/assignments`,
        subadmin,
        workspace.id,
        { memberIds: [employeeId] }
      )

      expectStatus(result, 403, type + ': out-of-scope write rejected')


      result = await request(
        'GET', path, admin, workspace.id
      )

      expectStatus(result, 200, type + ': state verification')
      assert.deepEqual(
        result.body.data.map(row => row.memberId).sort(),
        [employeeId, subadminId].sort()
      )

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId] }
      )

      expectStatus(result, 200, type + ': replacement')
      assert.equal(result.body.data.length, 1)
      assert.equal(result.body.data[0].memberId, employeeId)

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [] }
      )

      expectStatus(result, 200, type + ': clear assignments')
      assert.deepEqual(result.body.data, [])

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId] }
      )

      expectStatus(result, 200, type + ': restore assignment')
    }


    // Concurrent assignment replacement and authorization.

    for (const [type, id] of [
      ['projects', first.projectId],
      ['tasks', first.taskId]
    ]) {
      const path = `/${type}/${id}/assignments`

      let result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId, subadminId] }
      )

      expectStatus(result, 200, type + ': concurrency setup')

      const writes = await Promise.all([
        request('PUT', path, admin, workspace.id, {
          memberIds: [employeeId]
        }),
        request('PUT', path, admin, workspace.id, {
          memberIds: [subadminId]
        })
      ])

      assert.deepEqual(writes.map(write => write.status).sort(), [200, 409])
      const winner = writes.find(write => write.status === 200)
      assert.equal(writes.find(write => write.status === 409).body.code, 'ASSIGNMENT_REVISION_CONFLICT')

      result = await request(
        'GET', path, admin, workspace.id
      )

      expectStatus(result, 200, type + ': final state')

      assert.deepEqual(result.body.data, winner.body.data)
      assert.equal(result.body.revision, winner.body.revision)
      assert.equal(result.body.data.length, 1)

      assert.ok(
        [employeeId, subadminId].includes(
          result.body.data[0].memberId
        )
      )

      console.log('PASS: Atomic assignment replacement')

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId, subadminId] }
      )

      expectStatus(result, 200, type + ': revocation setup')

      const race = await Promise.all([
        request('PUT', path, admin, workspace.id, {
          memberIds: []
        }),
        request('PUT', path, subadmin, workspace.id, {
          memberIds: [employeeId]
        })
      ])

      if (race[0].status === 409) {
        expectStatus(race[1], 200, type + ': scoped edit committed first')
        assert.equal(race[0].body.code, 'ASSIGNMENT_REVISION_CONFLICT')
        const latest = await request('GET', path, admin, workspace.id)
        expectStatus(latest, 200, type + ': admin reviews current assignments')
        expectStatus(await request('PUT', path, admin, workspace.id, {
          memberIds: [], expectedRevision: latest.body.revision
        }), 200, type + ': admin revokes after refresh')
      } else {
        expectStatus(race[0], 200, type + ': admin revocation')
        expectStatus(race[1], 403, type + ': scoped manager lost access')
      }

      result = await request(
        'GET', path, admin, workspace.id
      )

      expectStatus(result, 200, type + ': revoked state')

      assert.deepEqual(result.body.data, [])

      result = await request(
        'PUT', path, subadmin, workspace.id,
        { memberIds: [employeeId] }
      )

      expectStatus(
        result, 403,
        type + ': revoked manager cannot reassign'
      )

      result = await request(
        'GET', `/${type}/${id}`, employee, workspace.id
      )

      expectStatus(
        result, 404,
        type + ': revoked employee cannot read'
      )

      result = await request(
        'PUT', path, admin, workspace.id,
        { memberIds: [employeeId] }
      )

      expectStatus(result, 200, type + ': restore fixture')

      console.log('PASS: Concurrent revocation security')
    }

    const removal = await request(
      'DELETE',
      `/workspaces/${workspace.id}/members/${employeeId}`,
      admin,
      workspace.id
    )

    expectStatus(removal, 200, 'Employee removed')

    for (const [type, id] of [
      ['projects', first.projectId],
      ['tasks', first.taskId]
    ]) {
      const result = await request(
        'GET',
        `/${type}/${id}/assignments`,
        admin,
        workspace.id
      )

      expectStatus(result, 200, type + ': cascade verification')
      assert.deepEqual(result.body.data, [])
    }

    const remaining = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM "ProjectAssignment"
         WHERE "memberId" = $1) AS projects,
        (SELECT COUNT(*) FROM "TaskAssignment"
         WHERE "memberId" = $1) AS tasks
    `, [employeeId])

    assert.equal(Number(remaining.rows[0].projects), 0)
    assert.equal(Number(remaining.rows[0].tasks), 0)

    console.log('PASS: Membership removal cascades verified')

  } finally {
    try {
      await cleanupResources()
      await fixtures.cleanup()
    } finally {
      await db.end()
    }
  }
})