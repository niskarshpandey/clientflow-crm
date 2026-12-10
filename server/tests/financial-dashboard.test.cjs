const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { assertTestDatabase } = require('../dist/config/test-database.js')
const { createFixtureSession } = require('./helpers/workspace-fixtures.cjs')

async function api(actor, workspace, method, path, status, data) {
  const response = await fetch('http://localhost:5001/api' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + actor.token,
      'X-Workspace-Id': workspace.id,
      'Content-Type': 'application/json'
    },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(15000)
  })
  const body = await response.json()
  assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(body))
  return body
}

const restricted = new Set(['budget', 'value', 'openPipelineValue', 'wonLeadValue', 'totalProjectBudget'])
function checkRedaction(record, path = '') {
  if (!record || typeof record !== 'object') return
  for (const [key, child] of Object.entries(record)) {
    assert.ok(!restricted.has(key), 'Financial field exposed at ' + path + '.' + key)
    checkRedaction(child, path + '.' + key)
  }
}

test('Financial writes, nested redaction and dashboard visibility by role and workspace', async () => {
  const env = parse(readFileSync('.env.test'))
  assert.equal(env.NODE_ENV, 'test')
  assertTestDatabase(env.DATABASE_URL)
  const fixtures = await createFixtureSession()
  const db = new Client({ connectionString: env.DATABASE_URL })
  await db.connect()
  const records = []
  async function create(actor, space, collection, data) {
    const { data: record } = await api(actor, space, 'POST', '/' + collection, 201, data)
    records.push({ id: record.id, space, actor, collection })
    return record
  }
  try {
    const admin = await fixtures.createUser('dashboard-admin')
    const sub = await fixtures.createUser('dashboard-sub')
    const user = await fixtures.createUser('dashboard-user')
    const space = await fixtures.createWorkspace(admin, 'Dashboard ' + fixtures.runId)
    const other = await fixtures.createWorkspace(admin, 'Other ' + fixtures.runId)
    const subId = await fixtures.addMember(space.id, sub.id, 'SUB_ADMIN')
    const userId = await fixtures.addMember(space.id, user.id, 'USER')
    const dueDate = new Date(Date.now() + 86400000).toISOString()
    async function group(ws, contactOwner, name) {
      const lead = await create(contactOwner, ws, 'leads', { name })
      const client = await create(contactOwner, ws, 'clients', { name })
      const project = await create(admin, ws, 'projects', { name, clientId: client.id, dueDate })
      const task = await create(admin, ws, 'tasks', { title: name, projectId: project.id, dueDate })
      return { leads: lead, clients: client, projects: project, tasks: task }
    }
    const hidden = await group(space, admin, 'Private contact')
    const visible = await group(space, sub, 'Visible contact')
    const foreign = await group(other, admin, 'Other workspace')
    async function assign(collection, ids) {
      const path = '/' + collection + '/' + visible[collection].id + '/assignments'
      const snapshot = await api(admin, space, 'GET', path, 200)
      await api(admin, space, 'PUT', path, 200, { expectedRevision: snapshot.revision, memberIds: ids })
    }
    for (const collection of ['projects', 'tasks']) await assign(collection, [subId, userId])

    for (const [collection, key, amount] of [['projects', 'budget', 7281], ['leads', 'value', 3982]]) {
      const path = '/' + collection + '/' + visible[collection].id
      const updated = await api(admin, space, 'PATCH', path, 200, { [key]: amount })
      assert.equal(Number(updated.data[key]), amount)
      assert.equal(Number((await api(admin, space, 'GET', path, 200)).data[key]), amount)
      for (const actor of [sub, user]) {
        const createInput = { name: 'Rejected financial creation', [key]: 999 }
        if (collection === 'projects') createInput.clientId = visible.clients.id
        await api(actor, space, 'POST', '/' + collection, 403, createInput)
        await api(actor, space, 'PATCH', path, 403, { [key]: 999, name: 'Rejected update' })
        const expected = collection === 'leads' && actor === user ? 403 : 200
        checkRedaction(await api(actor, space, 'GET', path, expected))
        checkRedaction(await api(actor, space, 'GET', '/' + collection, expected))
      }
      const query = collection === 'projects'
        ? 'SELECT budget AS amount, name FROM "Project" WHERE id=$1 AND "workspaceId"=$2'
        : 'SELECT value AS amount, name FROM "Lead" WHERE id=$1 AND "workspaceId"=$2'
      const result = await db.query(query, [visible[collection].id, space.id])
      assert.equal(Number(result.rows[0].amount), amount)
      assert.equal(result.rows[0].name, 'Visible contact')
    }
    for (const actor of [sub, user]) {
      for (const path of ['/tasks', '/tasks/' + visible.tasks.id, '/clients', '/clients/' + visible.clients.id]) {
        checkRedaction(await api(actor, space, 'GET', path, actor === user && path.startsWith('/clients') ? 403 : 200))
      }
    }
    async function dashboard(actor, ws, expected) {
      const { data } = await api(actor, ws, 'GET', '/dashboard/overview', 200)
      for (const [collection, rows] of Object.entries(expected)) {
        const title = collection[0].toUpperCase() + collection.slice(1)
        assert.equal(data.kpis['total' + title], rows.length)
        const counts = {}
        for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1
        assert.deepEqual(Object.fromEntries(data.distributions[collection].map(x => [x.status, x.count])), counts)
        const expectedIds = rows.map(row => row.id).sort()
        if (collection !== 'clients') {
          assert.deepEqual(data.recent[collection].map(row => row.id).sort(), expectedIds)
        }
        if (collection === 'projects' || collection === 'tasks') {
          assert.deepEqual(data.upcoming[collection].map(row => row.id).sort(), expectedIds)
        }
      }
      if (actor !== admin) checkRedaction(data)
      return data
    }
    const all = Object.keys(visible)
    const groups = (...sets) => Object.fromEntries(all.map(key => [key, sets.map(set => set[key])]))
    const overview = await dashboard(admin, space, groups(visible, hidden))
    assert.equal(Number(overview.kpis.totalProjectBudget), 7281)
    assert.equal(Number(overview.kpis.openPipelineValue), 3982)
    assert.equal(Number(overview.kpis.wonLeadValue), 0)
    await dashboard(admin, other, groups(foreign))
    await api(user, other, 'GET', '/dashboard/overview', 404)
    await dashboard(sub, space, groups(visible))
    const employee = { ...groups(visible), leads: [], clients: [] }
    await dashboard(user, space, employee)

    // The admin created visible.projects against a contact owned by the sub admin.
    assert.equal(visible.projects.clientId, visible.clients.id)
    const projectPath = '/projects/' + hidden.projects.id
    const reassigned = await api(admin, space, 'PATCH', projectPath, 200, { clientId: visible.clients.id })
    assert.equal(reassigned.data.clientId, visible.clients.id)
    const owned = await create(sub, space, 'projects', { name: 'Owned project', clientId: visible.clients.id })
    assert.equal(owned.clientId, visible.clients.id)
    const path = '/projects/' + visible.projects.id
    const original = (await api(admin, space, 'GET', path, 200)).data
    for (const [actor, client, status] of [
      [sub, hidden.clients, 404],
      [sub, foreign.clients, 404],
      [admin, foreign.clients, 404],
      [user, visible.clients, 403]
    ]) {
      await api(actor, space, 'POST', '/projects', status, { clientId: client.id, name: 'Denied project' })
      await api(actor, space, 'PATCH', path, status, { clientId: client.id, name: 'Denied change' })
      assert.deepEqual((await api(admin, space, 'GET', path, 200)).data, original)
    }
    await api(sub, space, 'PATCH', path, 200, { clientId: visible.clients.id })
    await api(admin, space, 'DELETE', '/projects/' + owned.id, 200)
    assert.equal(records.pop().id, owned.id)
    await api(admin, space, 'PATCH', '/workspaces/' + space.id + '/members/' + subId + '/role', 200, { role: 'USER' })
    await dashboard(sub, space, employee)
    await assign('projects', [])
    await dashboard(user, space, { ...employee, projects: [] })
    await assign('tasks', [])
    await dashboard(sub, space, groups())
    await dashboard(user, space, groups())
  } finally {
    try {
      const tables = { tasks: 'Task', projects: 'Project', clients: 'Client', leads: 'Lead' }
      // A project can reference a client created later by another member.
      const deletionOrder = Object.keys(tables).flatMap(collection =>
        records.filter(record => record.collection === collection)
      )
      for (const { id, collection, actor, space } of deletionOrder) {
        const result = await db.query('DELETE FROM "' + tables[collection] + '" WHERE id=$1 AND "ownerId"=$2 AND "workspaceId"=$3', [id, actor.id, space.id])
        assert.equal(result.rowCount, 1)
      }
      await fixtures.cleanup()
    } finally {
      await db.end()
    }
  }
})
