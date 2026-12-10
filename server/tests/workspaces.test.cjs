const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const {
  assertTestDatabase
} = require('../dist/config/test-database.js')

const BASE = 'http://localhost:5001/api'

async function request(method, path, token, body, extraHeaders = {}) {
  const headers = { ...extraHeaders }

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined
      ? undefined
      : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })

  return {
    status: response.status,
    body: await response.json()
  }
}

function expectStatus(result, expected, label) {
  assert.equal(
    result.status,
    expected,
    `${label}: ${JSON.stringify(result.body)}`
  )

  assert.equal(result.body.success, expected < 400)

  console.log('PASS: ' + label)
}

test('Workspace creation, membership and isolation', async () => {
  const config = parse(readFileSync('.env.test'))

  assert.equal(config.NODE_ENV, 'test')
  assertTestDatabase(config.DATABASE_URL)

  const health = await request('GET', '/health')

  assert.equal(health.status, 200)
  assert.equal(health.body.environment, 'test')

  const db = new Client({
    connectionString: config.DATABASE_URL
  })

  const runId = randomUUID()

  const emails = [
    `workspace-a-${runId}@example.com`,
    `workspace-b-${runId}@example.com`
  ]

  const password = 'WorkspaceTest!Password123'

  await db.connect()

  let verifiedDatabase = false

  try {
    const identity = await db.query(`
      SELECT current_database() AS database,
             current_user AS username
    `)

    assert.equal(
      identity.rows[0].database,
      'clientflow_test_db'
    )

    assert.equal(
      identity.rows[0].username,
      'clientflow_test_app'
    )

    verifiedDatabase = true

    console.log('PASS: Dedicated test database verified')

    async function createAccount(name, email) {
      const registration = await request(
        'POST',
        '/auth/register',
        null,
        { name, email, password }
      )

      expectStatus(registration, 201, name + ' registered')

      const login = await request(
        'POST',
        '/auth/login',
        null,
        { email, password }
      )

      expectStatus(login, 200, name + ' authenticated')

      assert.ok(login.body.data.token)

      return {
        id: registration.body.data.id,
        token: login.body.data.token
      }
    }

    const a = await createAccount(
      'Workspace Tester Alpha',
      emails[0]
    )

    const b = await createAccount(
      'Workspace Tester Beta',
      emails[1]
    )

    for (const [method, path, body] of [
      ['GET', '/workspaces'],
      ['POST', '/workspaces', { name: 'Unauthorized' }],
      ['GET', '/workspaces/' + randomUUID()]
    ]) {
      expectStatus(
        await request(method, path, null, body),
        401,
        method + ' ' + path + ' requires authentication'
      )
    }

    expectStatus(
      await request(
        'GET',
        '/workspaces',
        'invalid-token'
      ),
      401,
      'Invalid JWT rejected'
    )

    const initialA = await request(
      'GET',
      '/workspaces',
      a.token
    )

    const initialB = await request(
      'GET',
      '/workspaces',
      b.token
    )

    expectStatus(initialA, 200, 'Account A workspace list')
    expectStatus(initialB, 200, 'Account B workspace list')

    assert.equal(initialA.body.data.items.length, 1)
    assert.equal(initialB.body.data.items.length, 1)

    const personalA = initialA.body.data.items[0]
    const personalB = initialB.body.data.items[0]

    assert.equal(personalA.role, 'ADMIN')
    assert.equal(personalB.role, 'ADMIN')

    assert.equal(personalA.slug, 'personal-' + a.id)
    assert.equal(personalB.slug, 'personal-' + b.id)

    assert.notEqual(personalA.id, personalB.id)

    console.log('PASS: Independent personal workspaces')

    const invalidBodies = [
      {},
      { name: '' },
      { name: 'A' },
      { name: '123456' },
      { name: '   ' },
      { name: 'A'.repeat(101) },
      { name: 'Invalid\u0000Name' },
      { name: 'Valid Name', role: 'ADMIN' },
      { name: 'Valid Name', userId: b.id },
      { name: 'Valid Name', slug: 'injected-slug' },
      { name: 'Valid Name', members: [] },
      { name: 123 }
    ]

    for (let i = 0; i < invalidBodies.length; i++) {
      expectStatus(
        await request(
          'POST',
          '/workspaces',
          a.token,
          invalidBodies[i]
        ),
        400,
        'Invalid workspace payload ' + (i + 1)
      )
    }

    const afterInvalid = await request(
      'GET',
      '/workspaces',
      a.token
    )

    assert.equal(afterInvalid.body.data.pagination.total, 1)

    console.log('PASS: Invalid requests created no workspaces')

    const created = await request(
      'POST',
      '/workspaces',
      a.token,
      { name: '  Alpha Business Workspace  ' }
    )

    expectStatus(created, 201, 'New workspace created')

    const workspace = created.body.data

    assert.equal(workspace.name, 'Alpha Business Workspace')
    assert.equal(workspace.role, 'ADMIN')
    assert.ok(workspace.slug.startsWith('workspace-'))

    console.log('PASS: Workspace normalization and creator role')

    const own = await request(
      'GET',
      '/workspaces/' + workspace.id,
      a.token
    )

    expectStatus(own, 200, 'Creator can access workspace')

    assert.equal(own.body.data.id, workspace.id)
    assert.equal(own.body.data.role, 'ADMIN')

    assert.equal('password' in own.body.data, false)
    assert.equal('members' in own.body.data, false)

    const forbidden = await request(
      'GET',
      '/workspaces/' + workspace.id,
      b.token
    )

    expectStatus(
      forbidden,
      404,
      'Account B cannot access Account A workspace'
    )

    const nonexistent = await request(
      'GET',
      '/workspaces/' + randomUUID(),
      b.token
    )

    expectStatus(nonexistent, 404, 'Unknown workspace rejected')

    assert.deepEqual(forbidden.body, nonexistent.body)

    console.log('PASS: Workspace existence not disclosed')

    expectStatus(
      await request(
        'GET',
        '/workspaces/' + personalB.id,
        a.token
      ),
      404,
      'Account A cannot access Account B personal workspace'
    )

    expectStatus(
      await request(
        'GET',
        '/workspaces/invalid-uuid',
        a.token
      ),
      400,
      'Invalid workspace UUID rejected'
    )

    const listA = await request(
      'GET',
      '/workspaces',
      a.token
    )

    const listB = await request(
      'GET',
      '/workspaces',
      b.token
    )

    expectStatus(listA, 200, 'Updated Account A workspace list')
    expectStatus(listB, 200, 'Updated Account B workspace list')

    assert.equal(listA.body.data.pagination.total, 2)
    assert.equal(listB.body.data.pagination.total, 1)

    assert.deepEqual(
      listA.body.data.items.map(item => item.id).sort(),
      [personalA.id, workspace.id].sort()
    )

    assert.deepEqual(
      listB.body.data.items.map(item => item.id),
      [personalB.id]
    )

    console.log('PASS: Workspace listing isolation')

    const page1 = await request(
      'GET',
      '/workspaces?page=1&limit=1',
      a.token
    )

    const page2 = await request(
      'GET',
      '/workspaces?page=2&limit=1',
      a.token
    )

    expectStatus(page1, 200, 'Pagination page 1')
    expectStatus(page2, 200, 'Pagination page 2')

    assert.equal(page1.body.data.items.length, 1)
    assert.equal(page2.body.data.items.length, 1)
    assert.equal(page1.body.data.pagination.totalPages, 2)

    assert.notEqual(
      page1.body.data.items[0].id,
      page2.body.data.items[0].id
    )

    console.log('PASS: Workspace pagination consistency')

    for (const query of [
      'page=0',
      'page=-1',
      'page=abc',
      'page=1.5',
      'limit=0',
      'limit=101',
      'role=ADMIN',
      'userId=' + b.id
    ]) {
      expectStatus(
        await request(
          'GET',
          '/workspaces?' + query,
          a.token
        ),
        400,
        'Invalid query: ' + query
      )
    }

    expectStatus(
      await request('GET', '/workspaces/active'),
      401,
      'Active workspace requires authentication'
    )

    expectStatus(
      await request(
        'GET',
        '/workspaces/active',
        a.token
      ),
      400,
      'Missing workspace header rejected'
    )

    for (const invalidId of [
      '',
      'invalid-uuid',
      workspace.id + ',' + personalA.id
    ]) {
      expectStatus(
        await request(
          'GET',
          '/workspaces/active',
          a.token,
          undefined,
          { 'X-Workspace-Id': invalidId }
        ),
        400,
        'Invalid workspace header rejected'
      )
    }

    const activeBusiness = await request(
      'GET',
      '/workspaces/active',
      a.token,
      undefined,
      { 'X-Workspace-Id': workspace.id }
    )

    expectStatus(
      activeBusiness,
      200,
      'Business workspace selected'
    )

    assert.equal(activeBusiness.body.data.id, workspace.id)
    assert.equal(activeBusiness.body.data.role, 'ADMIN')

    const activePersonal = await request(
      'GET',
      '/workspaces/active',
      a.token,
      undefined,
      { 'X-Workspace-Id': personalA.id }
    )

    expectStatus(
      activePersonal,
      200,
      'Personal workspace selected'
    )

    assert.equal(activePersonal.body.data.id, personalA.id)

    const deniedActive = await request(
      'GET',
      '/workspaces/active',
      b.token,
      undefined,
      { 'X-Workspace-Id': workspace.id }
    )

    expectStatus(
      deniedActive,
      404,
      'Unauthorized active workspace blocked'
    )

    const unknownActive = await request(
      'GET',
      '/workspaces/active',
      b.token,
      undefined,
      { 'X-Workspace-Id': randomUUID() }
    )

    expectStatus(
      unknownActive,
      404,
      'Unknown active workspace blocked'
    )

    assert.deepEqual(
      deniedActive.body,
      unknownActive.body
    )

    console.log('PASS: Active workspace selection verified')

    // Day 20: CRM workspace isolation

    const crmRecords = []

    const scoped = (method, path, token, workspaceId, body) =>
      request(
        method,
        path,
        token,
        body,
        { 'X-Workspace-Id': workspaceId }
      )

    async function createCrm(path, workspaceId, body) {
      const result = await scoped(
        'POST', path, a.token, workspaceId, body
      )

      if (result.status === 201 && result.body?.data?.id) {
        crmRecords.push({
          path: path + '/' + result.body.data.id,
          workspaceId
        })
      }

      expectStatus(result, 201, 'Created ' + path)

      assert.ok(result.body.data.id)

      return result.body.data
    }

    try {
      for (const path of [
        '/leads',
        '/clients',
        '/projects',
        '/tasks',
        '/dashboard/overview'
      ]) {
        expectStatus(
          await request('GET', path, a.token),
          400,
          'Missing workspace header: ' + path
        )

        expectStatus(
          await scoped(
            'GET', path, a.token, 'invalid-uuid'
          ),
          400,
          'Invalid workspace header: ' + path
        )

        expectStatus(
          await scoped(
            'GET', path, b.token, workspace.id
          ),
          404,
          'Unauthorized workspace: ' + path
        )
      }

      const leadA = await createCrm(
        '/leads', personalA.id,
        { name: 'Personal Isolation Lead' }
      )

      const leadB = await createCrm(
        '/leads', workspace.id,
        { name: 'Business Isolation Lead' }
      )

      const clientA = await createCrm(
        '/clients', personalA.id,
        { name: 'Personal Isolation Client' }
      )

      const clientB = await createCrm(
        '/clients', workspace.id,
        { name: 'Business Isolation Client' }
      )

      const projectA = await createCrm(
        '/projects', personalA.id,
        {
          name: 'Personal Isolation Project',
          clientId: clientA.id
        }
      )

      const projectB = await createCrm(
        '/projects', workspace.id,
        {
          name: 'Business Isolation Project',
          clientId: clientB.id
        }
      )

      const taskA = await createCrm(
        '/tasks', personalA.id,
        {
          title: 'Personal Isolation Task',
          projectId: projectA.id
        }
      )

      const taskB = await createCrm(
        '/tasks', workspace.id,
        {
          title: 'Business Isolation Task',
          projectId: projectB.id
        }
      )


      // Dashboard aggregate isolation

      for (const [activeId, lead, project, task, value, budget] of [
        [personalA.id, leadA, projectA, taskA, 12500, 25000],
        [workspace.id, leadB, projectB, taskB, 75000, 95000]
      ]) {
        expectStatus(
          await scoped(
            'PATCH', '/leads/' + lead.id,
            a.token, activeId, { value, status: 'WON' }
          ),
          200,
          'Dashboard lead value prepared'
        )

        expectStatus(
          await scoped(
            'PATCH', '/projects/' + project.id,
            a.token, activeId, { budget }
          ),
          200,
          'Dashboard project budget prepared'
        )

        const result = await scoped(
          'GET', '/dashboard/overview', a.token, activeId
        )

        expectStatus(result, 200, 'Workspace dashboard accessible')

        const data = result.body.data

        assert.equal(data.kpis.totalLeads, 1)
        assert.equal(data.kpis.totalClients, 1)
        assert.equal(data.kpis.totalProjects, 1)
        assert.equal(data.kpis.totalTasks, 1)
        assert.equal(data.kpis.wonLeads, 1)
        assert.equal(data.kpis.leadConversionRate, 100)

        assert.equal(Number(data.kpis.wonLeadValue), value)
        assert.equal(Number(data.kpis.openPipelineValue), 0)
        assert.equal(Number(data.kpis.totalProjectBudget), budget)

        assert.deepEqual(
          data.recent.leads.map(item => item.id),
          [lead.id]
        )

        assert.deepEqual(
          data.recent.projects.map(item => item.id),
          [project.id]
        )

        assert.deepEqual(
          data.recent.tasks.map(item => item.id),
          [task.id]
        )

        for (const distribution of Object.values(data.distributions)) {
          assert.equal(
            distribution.reduce((sum, item) => sum + item.count, 0),
            1
          )
        }
      }

      const emptyDashboard = await scoped(
        'GET', '/dashboard/overview', b.token, personalB.id
      )

      expectStatus(emptyDashboard, 200, 'Independent account dashboard')

      for (const value of Object.values(emptyDashboard.body.data.kpis)) {
        assert.equal(Number(value), 0)
      }

      for (const group of [
        emptyDashboard.body.data.recent,
        emptyDashboard.body.data.upcoming,
        emptyDashboard.body.data.distributions
      ]) {
        for (const items of Object.values(group)) {
          assert.equal(items.length, 0)
        }
      }

      console.log('PASS: Dashboard aggregate and recent data isolation')


      // Cross-workspace relationship protection

      for (const [activeId, ownProject, ownTask, foreignClient, foreignProject, foreignLead] of [
        [personalA.id, projectA, taskA, clientB, projectB, leadB],
        [workspace.id, projectB, taskB, clientA, projectA, leadA]
      ]) {
        const invalidProject = await scoped(
          'POST', '/projects', a.token, activeId,
          {
            name: 'Invalid Cross Workspace Project',
            clientId: foreignClient.id
          }
        )

        if (invalidProject.status === 201 && invalidProject.body.data?.id) {
          crmRecords.push({
            path: '/projects/' + invalidProject.body.data.id,
            workspaceId: activeId
          })
        }

        expectStatus(
          invalidProject, 404,
          'Cross-workspace project creation blocked'
        )

        expectStatus(
          await scoped(
            'PATCH', '/projects/' + ownProject.id,
            a.token, activeId,
            { clientId: foreignClient.id }
          ),
          404,
          'Cross-workspace project reassignment blocked'
        )

        const invalidTask = await scoped(
          'POST', '/tasks', a.token, activeId,
          {
            title: 'Invalid Cross Workspace Task',
            projectId: foreignProject.id
          }
        )

        if (invalidTask.status === 201 && invalidTask.body.data?.id) {
          crmRecords.push({
            path: '/tasks/' + invalidTask.body.data.id,
            workspaceId: activeId
          })
        }

        expectStatus(
          invalidTask, 404,
          'Cross-workspace task creation blocked'
        )

        expectStatus(
          await scoped(
            'PATCH', '/tasks/' + ownTask.id,
            a.token, activeId,
            { projectId: foreignProject.id }
          ),
          404,
          'Cross-workspace task reassignment blocked'
        )

        const invalidConversion = await scoped(
          'POST', '/clients/convert-lead',
          a.token, activeId,
          { leadId: foreignLead.id }
        )

        if (invalidConversion.status === 201 && invalidConversion.body.data?.id) {
          crmRecords.push({
            path: '/clients/' + invalidConversion.body.data.id,
            workspaceId: activeId
          })
        }

        expectStatus(
          invalidConversion, 404,
          'Cross-workspace lead conversion blocked'
        )

        const projectCheck = await scoped(
          'GET', '/projects/' + ownProject.id,
          a.token, activeId
        )

        expectStatus(projectCheck, 200, 'Original project preserved')

        assert.equal(
          projectCheck.body.data.clientId,
          ownProject.clientId
        )

        const taskCheck = await scoped(
          'GET', '/tasks/' + ownTask.id,
          a.token, activeId
        )

        expectStatus(taskCheck, 200, 'Original task preserved')

        assert.equal(
          taskCheck.body.data.projectId,
          ownTask.projectId
        )
      }

      console.log('PASS: Cross-workspace relationship protection')

      const modules = [
        ['/leads', leadA, leadB],
        ['/clients', clientA, clientB],
        ['/projects', projectA, projectB],
        ['/tasks', taskA, taskB]
      ]

      for (const [path, recordA, recordB] of modules) {
        const listA = await scoped(
          'GET', path, a.token, personalA.id
        )

        const listB = await scoped(
          'GET', path, a.token, workspace.id
        )

        expectStatus(listA, 200, 'Personal list: ' + path)
        expectStatus(listB, 200, 'Business list: ' + path)

        assert.equal(listA.body.pagination.total, 1)
        assert.equal(listB.body.pagination.total, 1)

        assert.deepEqual(
          listA.body.data.map(item => item.id),
          [recordA.id]
        )

        assert.deepEqual(
          listB.body.data.map(item => item.id),
          [recordB.id]
        )

        for (const [activeId, ownRecord, foreignRecord] of [
          [personalA.id, recordA, recordB],
          [workspace.id, recordB, recordA]
        ]) {
          expectStatus(
            await scoped(
              'GET',
              path + '/' + ownRecord.id,
              a.token,
              activeId
            ),
            200,
            'Own record accessible: ' + path
          )

          const foreignPath = path + '/' + foreignRecord.id

          const patch = path === '/tasks'
            ? { title: 'Unauthorized Change' }
            : { name: 'Unauthorized Change' }

          expectStatus(
            await scoped(
              'GET', foreignPath, a.token, activeId
            ),
            404,
            'Cross-workspace read blocked: ' + path
          )

          expectStatus(
            await scoped(
              'PATCH', foreignPath, a.token, activeId, patch
            ),
            404,
            'Cross-workspace update blocked: ' + path
          )

          expectStatus(
            await scoped(
              'DELETE', foreignPath, a.token, activeId
            ),
            404,
            'Cross-workspace deletion blocked: ' + path
          )
        }

        const otherAccount = await scoped(
          'GET', path, b.token, personalB.id
        )

        expectStatus(
          otherAccount, 200,
          'Second account list: ' + path
        )

        assert.equal(otherAccount.body.pagination.total, 0)

        expectStatus(
          await scoped(
            'GET',
            path + '/' + recordA.id,
            b.token,
            personalB.id
          ),
          404,
          'Cross-account record blocked: ' + path
        )
      }

      console.log(
        'PASS: All four CRM modules isolated by workspace'
      )

      console.log(
        'PASS: Same JWT cannot access another workspace record'
      )

    } finally {
      const cleanupErrors = []

      for (const record of crmRecords.reverse()) {
        try {
          const result = await scoped(
            'DELETE',
            record.path,
            a.token,
            record.workspaceId
          )

          if (![200, 204, 404].includes(result.status)) {
            cleanupErrors.push(
              record.path + ': HTTP ' + result.status
            )
          }
        } catch (error) {
          cleanupErrors.push(String(error))
        }
      }

      assert.deepEqual(cleanupErrors, [])

      console.log('PASS: CRM isolation fixtures cleaned')
    }


    const membership = await db.query(`
      SELECT wm.role, wm."userId", u.role AS platform_role
      FROM "WorkspaceMember" wm
      JOIN "User" u ON u.id = wm."userId"
      WHERE wm."workspaceId" = $1
    `, [workspace.id])

    assert.equal(membership.rowCount, 1)
    assert.equal(membership.rows[0].userId, a.id)
    assert.equal(membership.rows[0].role, 'ADMIN')
    assert.equal(membership.rows[0].platform_role, 'USER')

    console.log('PASS: Persistent workspace membership')
    console.log('PASS: Platform and workspace roles remain separate')

    console.log('ALL WORKSPACE SECURITY CHECKS PASSED')

  } finally {
    try {
      if (verifiedDatabase) {
        await db.query('BEGIN')

        try {
          const users = await db.query(`
            SELECT id FROM "User"
            WHERE email = ANY($1::text[])
          `, [emails])

          const userIds = users.rows.map(row => row.id)

          const workspaces = await db.query(`
            SELECT w.id
            FROM "Workspace" w
            JOIN "WorkspaceMember" wm
              ON wm."workspaceId" = w.id
            WHERE wm."userId" = ANY($1::text[])
              AND NOT EXISTS (
                SELECT 1 FROM "WorkspaceMember" other
                WHERE other."workspaceId" = w.id
                  AND NOT (other."userId" = ANY($1::text[]))
              )
          `, [userIds])

          const workspaceIds = [
            ...new Set(workspaces.rows.map(row => row.id))
          ]

          await db.query(`
            DELETE FROM "WorkspaceMember"
            WHERE "userId" = ANY($1::text[])
              AND "workspaceId" = ANY($2::text[])
          `, [userIds, workspaceIds])

          await db.query(
            'DELETE FROM "AuditLog" WHERE "workspaceId"=ANY($1::text[]) AND "actorUserId"=ANY($2::text[])',
            [workspaceIds, userIds]
          )

          await db.query(`
            DELETE FROM "Workspace"
            WHERE id = ANY($1::text[])
          `, [workspaceIds])

          const removed = await db.query(`
            DELETE FROM "User"
            WHERE id = ANY($1::text[])
              AND email = ANY($2::text[])
          `, [userIds, emails])

          assert.equal(removed.rowCount, userIds.length)

          const remaining = await db.query(`
            SELECT COUNT(*)::int AS total
            FROM "User"
            WHERE email = ANY($1::text[])
          `, [emails])

          assert.equal(remaining.rows[0].total, 0)

          await db.query('COMMIT')

          console.log(
            'PASS: Cleanup completed; users removed: ' +
            removed.rowCount +
            ', workspaces removed: ' +
            workspaceIds.length
          )

        } catch (error) {
          await db.query('ROLLBACK')
          throw error
        }
      }
    } finally {
      await db.end()
    }
  }
})
