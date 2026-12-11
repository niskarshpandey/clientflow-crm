const assert = require('node:assert/strict')

const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { createFixtureSession } = require('./workspace-fixtures.cjs')
const { assertTestDatabase } = require('../../dist/config/test-database.js')

async function withTeam(run) {
  const config = parse(readFileSync('.env.test'))
  assert.equal(config.NODE_ENV, 'test')
  assertTestDatabase(config.DATABASE_URL)
  const fixtures = await createFixtureSession()
  const db = new Client({connectionString:config.DATABASE_URL})
  await db.connect()
  const tracked = []
  try {
    const admin = await fixtures.createUser('history-admin')
    const sub = await fixtures.createUser('history-sub')
    const user = await fixtures.createUser('history-user')
    const space = await fixtures.createWorkspace(admin,'History ' + fixtures.runId)
    const other = await fixtures.createWorkspace(admin,'Other ' + fixtures.runId)
    const subId = await fixtures.addMember(space.id,sub.id,'SUB_ADMIN')
    const userId = await fixtures.addMember(space.id,user.id,'USER')
    async function request(actor, method, path, status, data, ws = space) {
      const res = await fetch('http://localhost:5001/api'+path, {
        method, headers:{ Authorization:'Bearer '+actor.token,'X-Workspace-Id':ws.id,'Content-Type':'application/json' },
        body:data === undefined ? undefined : JSON.stringify(data), signal:AbortSignal.timeout(10000)
      })
      const result = await res.json()
      assert.equal(res.status,status,method+' '+path+': '+result.message)
      return result
    }
    function track(table, row) {
      assert.ok(['Lead', 'Client', 'Project', 'Task'].includes(table))
      assert.ok([space.id, other.id].includes(row.workspaceId))
      assert.ok([admin.id, sub.id, user.id].includes(row.ownerId))
      tracked.push({ table, row })
    }
    async function create(actor, table, data, ws = space) {
      const {data: row} = await request(actor,'POST','/'+table.toLowerCase()+'s',201,data,ws)
      track(table, row)
      return row
    }
    async function assign(path, memberIds) {
      const state = await request(admin,'GET',path,200)
      await request(admin,'PUT',path,200,{memberIds,expectedRevision:state.revision})
    }
    await run({ track, admin, sub, user, space, other, subId, userId, request, create, assign, fixtures, db, config })
  } finally {
    try {
      for (const {table,row} of tracked.reverse()) {
        await db.query('DELETE FROM "'+table+'" WHERE id=$1 AND "workspaceId"=$2 AND "ownerId"=$3',[row.id,row.workspaceId,row.ownerId])
      }
      await fixtures.cleanup()
    } finally { await db.end() }
  }
}

module.exports = { withTeam }
