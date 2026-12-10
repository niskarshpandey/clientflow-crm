const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { createFixtureSession } = require('./helpers/workspace-fixtures.cjs')
const { assertTestDatabase } = require('../dist/config/test-database.js')

async function request(actor, workspace, method, path, status, data) {
  const response = await fetch('http://localhost:5001/api' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + actor.token,
      'X-Workspace-Id': workspace.id,
      'X-Request-Id': 'untrusted-correlation',
      'Content-Type': 'application/json'
    },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(15000)
  })
  const body = await response.json()
  assert.equal(response.status, status, method + ' ' + path + ': ' + body.message)
  const requestId = response.headers.get('x-request-id')
  assert.match(requestId, /^[0-9a-f-]{36}$/)
  return { ...body, requestId }
}

test('Workspace audit lifecycle, redaction, atomicity and historical attribution', async () => {
  const env = parse(readFileSync('.env.test'))
  assert.equal(env.NODE_ENV, 'test')
  assertTestDatabase(env.DATABASE_URL)
  const fixtures = await createFixtureSession()
  const db = new Client({ connectionString: env.DATABASE_URL })
  await db.connect()
  const tracked = []
  try {
    const admin = await fixtures.createUser('audit-admin')
    const employee = await fixtures.createUser('audit-employee')
    const adminSpace = await fixtures.createWorkspace(admin, 'Audit ' + fixtures.runId)
    const other = await fixtures.createWorkspace(admin, 'Other audit ' + fixtures.runId)
    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)
    const events = async (workspace = adminSpace) => (await db.query(
      'SELECT * FROM "AuditLog" WHERE "workspaceId"=$1 ORDER BY "createdAt", id', [workspace.id]
    )).rows
    async function verifyEvent(response, actor, role, entityType, entityId, action, metadata) {
      const rows = (await events()).filter(row => row.requestId === response.requestId)
      assert.equal(rows.length, 1, 'event count for ' + action)
      const row = rows[0]
      assert.deepEqual([row.actorUserId, row.actorRole, row.entityType, row.entityId, row.action],
        [actor.id, role, entityType, entityId, action])
      assert.equal(row.entityLabel, entityType + ' ' + entityId.slice(0, 8))
      assert.deepEqual(row.metadata, metadata)
    }
    const call = (method, path, expected, data, actor = admin) =>
      request(actor, adminSpace, method, path, expected, data)
    async function create(table, data, actor = admin) {
      const result = await call('POST', '/' + table.toLowerCase() + 's', 201, data, actor)
      tracked.push({ table, record: result.data })
      await verifyEvent(result, actor, actor === admin ? 'ADMIN' : 'SUB_ADMIN',
        table, result.data.id, 'CREATED', { status: result.data.status })
      return result.data
    }
    const initial = await events()
    assert.equal(initial.length, 1)
    assert.equal(initial[0].action, 'CREATED')
    assert.equal(initial[0].entityId, adminSpace.id)
    assert.equal(initial[0].actorUserId, admin.id)
    const base = '/workspaces/' + adminSpace.id
    const rename = await call('PATCH', base, 200, { name: 'Renamed audit workspace' })
    await verifyEvent(rename, admin, 'ADMIN', 'Workspace', adminSpace.id, 'RENAMED', {})

    const invite = async () => {
      const result = await fixtures.createInvitation(admin, adminSpace.id, employee, 'SUB_ADMIN')
      assert.equal(result.status, 201)
      const invitation = result.body.data
      const rows = (await events()).filter(row => row.entityId === invitation.id)
      assert.equal(rows.length, 1)
      assert.equal(rows[0].action, 'INVITED')
      assert.deepEqual(rows[0].metadata, { role: 'SUB_ADMIN' })
      assert.equal(rows[0].actorUserId, admin.id)
      return invitation
    }
    const cancelled = await invite()
    await verifyEvent(await call('DELETE', base + '/invitations/' + cancelled.id, 200),
      admin, 'ADMIN', 'WorkspaceInvitation', cancelled.id, 'CANCELLED', {})
    const invitation = await invite()
    const acceptance = await call('POST', '/workspaces/invitations/accept', 200, { token: invitation.token }, employee)
    const memberId = acceptance.data.id
    await verifyEvent(acceptance, employee, 'SUB_ADMIN', 'WorkspaceInvitation', invitation.id, 'ACCEPTED', { role: 'SUB_ADMIN' })

    const marker = 'Private content excluded from audit'
    const lead = await create('Lead', { name: 'Audit Lead', notes: marker }, employee)
    const client = await create('Client', { name: 'Audit Client', notes: marker })
    const project = await create('Project', { name: 'Audit Project', clientId: client.id, budget: 783291 })
    const task = await create('Task', { title: 'Audit Task', projectId: project.id })

    for (const [type, record, field, status] of [
      ['Lead', lead, 'notes', 'WON'], ['Client', client, 'notes', 'INACTIVE'],
      ['Project', project, 'description', 'IN_PROGRESS'], ['Task', task, 'description', 'COMPLETED']
    ]) {
      const path = '/' + type.toLowerCase() + 's/' + record.id
      const update = await call('PATCH', path, 200, { [field]: marker })
      await verifyEvent(update, admin, 'ADMIN', type, record.id, 'UPDATED', { fields: [field] })
      const change = await call('PATCH', path, 200, { status })
      await verifyEvent(change, admin, 'ADMIN', type, record.id, 'STATUS_CHANGED',
        { from: record.status, to: status, fields: ['status'] })
    }
    for (const [type, record] of [['Project', project], ['Task', task]]) {
      const path = '/' + type.toLowerCase() + 's/' + record.id + '/assignments'
      const snapshot = await call('GET', path, 200)
      const input = { memberIds: [memberId], expectedRevision: snapshot.revision }
      const saved = await call('PUT', path, 200, input)
      await verifyEvent(saved, admin, 'ADMIN', type, record.id, 'ASSIGNMENTS_CHANGED', { added: 1, removed: 0 })
      const stale = await call('PUT', path, 409, input)
      const noop = await call('PUT', path, 200, { ...input, expectedRevision: saved.revision })
      assert.ok((await events()).every(row => ![stale.requestId, noop.requestId].includes(row.requestId)))
    }

    const conversion = await call('POST', '/clients/convert-lead', 201, { leadId: lead.id }, employee)
    tracked.push({ table: 'Client', record: conversion.data })
    await verifyEvent(conversion, employee, 'SUB_ADMIN', 'Lead', lead.id, 'CONVERTED', {})
    const rejected = [
      await call('DELETE', '/clients/' + client.id, 409),
      await call('PATCH', '/leads/' + lead.id, 403, { value: 783291 }, employee),
      await call('POST', '/leads', 400, { name: 'Injected', actorRole: 'ADMIN' }),
      await request(admin, other, 'PATCH', '/leads/' + lead.id, 404, { notes: marker })
    ]
    assert.ok((await events()).every(row => rejected.every(result => result.requestId !== row.requestId)))
    assert.equal((await events(other)).length, 1)

    // The database also rejects a genuine user whose membership is in another workspace.
    await assert.rejects(db.query(
      'INSERT INTO "AuditLog" (id,"workspaceId","actorUserId","actorRole",action,"entityType","entityId","entityLabel",metadata) ' +
      "VALUES (gen_random_uuid(),$1,$2,'SUB_ADMIN','CREATED','Workspace',$1,$3,'{}')",
      [other.id, employee.id, 'Workspace ' + other.id.slice(0, 8)]
    ), error => error.code === '23514' && error.message.includes('Invalid audit actor scope'))

    // Exercise the actual create service and its transaction, with a test-local
    // Prisma extension simulating an audit writer using the wrong workspace.
    Object.assign(process.env, env)
    const config = require('../dist/config/prisma.js')
    const real = config.prisma
    const { createClient } = require('../dist/modules/clients/client.service.js')
    const miswired = real.$extends({ query: { auditLog: {
      async create({ args, query }) {
        args.data.workspaceId = other.id
        return query(args)
      }
    } } })
    try {
      config.prisma = miswired
      await assert.rejects(createClient(admin.id, adminSpace.id, { name: 'Rollback fixture' }),
        /Invalid audit entity scope/)
    } finally {
      config.prisma = real
      await real.$disconnect()
    }
    assert.equal((await db.query('SELECT id FROM "Client" WHERE "workspaceId"=$1 AND name=$2',
      [adminSpace.id, 'Rollback fixture'])).rowCount, 0)
    assert.equal((await events(other)).length, 1)

    const rolePath = base + '/members/' + memberId
    const changed = await call('PATCH', rolePath + '/role', 200, { role: 'USER' })
    await verifyEvent(changed, admin, 'ADMIN', 'WorkspaceMember', memberId, 'ROLE_CHANGED', { from: 'SUB_ADMIN', to: 'USER' })
    await verifyEvent(await call('DELETE', rolePath, 200), admin, 'ADMIN', 'WorkspaceMember', memberId, 'REMOVED', { role: 'USER' })
    for (const [type, record] of [['Task', task], ['Project', project], ['Client', client], ['Lead', lead]]) {
      const deletion = await call('DELETE', '/' + type.toLowerCase() + 's/' + record.id, 200)
      await verifyEvent(deletion, admin, 'ADMIN', type, record.id, 'DELETED', {})
    }
    const history = await events()
    assert.ok(history.some(row => row.entityId === lead.id && row.actorUserId === employee.id && row.actorRole === 'SUB_ADMIN'))
    const serialized = JSON.stringify(history)
    for (const sensitive of [marker, admin.email, employee.email, admin.token, employee.token, invitation.token]) {
      assert.ok(!serialized.includes(sensitive))
    }
    assert.ok(history.every(row => !JSON.stringify(row.metadata).includes('783291')))
    assert.equal(new Set(history.map(row => row.id)).size, history.length)
  } finally {
    try {
      for (const { table, record } of tracked.reverse()) {
        await db.query('DELETE FROM "' + table + '" WHERE id=$1 AND "workspaceId"=$2 AND "ownerId"=$3',
          [record.id, record.workspaceId, record.ownerId])
      }
      await fixtures.cleanup()
    } finally {
      await db.end()
    }
  }
})
