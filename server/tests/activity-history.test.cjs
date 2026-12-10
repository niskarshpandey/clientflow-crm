const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { createFixtureSession } = require('./helpers/workspace-fixtures.cjs')
const { assertTestDatabase } = require('../dist/config/test-database.js')

test('Activity History applies current scope before counting, filtering and paging', async () => {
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
    async function create(actor, table, data, ws = space) {
      const {data: row} = await request(actor,'POST','/'+table.toLowerCase()+'s',201,data,ws)
      tracked.push({table,row})
      return row
    }
    async function items(actor, query='', ws=space) {
      return (await request(actor,'GET','/activity'+query,200,undefined,ws)).data
    }
    const privateText = 'Confidential audit fixture'
    const lead = await create(sub,'Lead',{name:'History Lead',notes:privateText})
    const client = await create(sub,'Client',{name:'History Client'})
    const project = await create(sub,'Project',{name:'History Project',clientId:client.id})
    const task = await create(sub,'Task',{title:'History Task',projectId:project.id})
    const external = await create(admin,'Lead',{name:'Foreign Lead'},other)
    async function assign(path, memberIds) {
      const state = await request(admin,'GET',path,200)
      await request(admin,'PUT',path,200,{memberIds,expectedRevision:state.revision})
    }
    const taskAssignments = '/tasks/'+task.id+'/assignments'
    await assign(taskAssignments,[subId,userId])
    await request(user,'PATCH','/tasks/'+task.id,200,{status:'IN_PROGRESS'})
    const all = await items(admin,'?limit=50')
    assert.ok(all.items.some(e=>e.entity==='Workspace'))
    assert.ok(all.items.every(e=>e.entityId!==external.id))
    const own = await items(sub)
    assert.deepEqual(own.items.map(e=>e.entity).sort(),['Client','Lead','Project','Task'])
    assert.equal(own.total,4)
    const mine = await items(user)
    assert.equal(mine.total,1)
    assert.deepEqual(mine.items[0].actor,{self:true})
    assert.equal(mine.items[0].entityId,task.id)
    assert.deepEqual(Object.keys(mine.items[0]).sort(),['action','actor','createdAt','entity','entityId','id','metadata'])
    assert.ok(!JSON.stringify(all).includes(privateText))
    assert.equal((await items(admin,'?actor='+user.id)).total,1)
    for (const actor of [sub,user]) {
      await request(actor,'GET','/activity?actor='+admin.id,403)
      assert.equal((await items(actor,'?entity=Workspace')).total,0)
      assert.equal((await items(actor,'?action=INVITED')).total,0)
      assert.equal((await items(actor,'?search='+external.id)).total,0)
      await request(actor,'GET','/activity',404,undefined,other)
    }
    for(const query of ['limit=0','limit=51','limit=1.5','page=2','snapshot=no','actor=bad','entity=x','action=x',
      'search=%25','start=2026-02-30','start=2026-02-03&end=2026-02-01','role=ADMIN','limit=1&limit=2']){
      await request(admin,'GET','/activity?'+query,400)
    }
    for(const method of ['POST','PATCH','PUT','DELETE']) await request(admin,method,'/activity',404)
    assert.equal((await items(sub,'?entity=Lead&action=CREATED&search='+lead.id.slice(0,6))).total,1)
    assert.equal((await items(admin,'?end=2000-01-01')).total,0)

    // Insert tied timestamps for this fixture only. Then add another event in
    // the middle of the original sort range while the pagination session is open.
    async function tiedEvent() {
      const id=randomUUID()
      await db.query('INSERT INTO "AuditLog" (id,"workspaceId","actorUserId","actorRole",action,"entityType","entityId","entityLabel",metadata,"createdAt") VALUES ($1,$2,$3,\'SUB_ADMIN\',\'UPDATED\',\'Lead\',$4,$5,$6,$7)',
        [id,space.id,sub.id,lead.id,'Lead '+lead.id.slice(0,8),{fields:['notes']},'2020-01-01T00:00:00Z'])
      return id
    }
    const tieA=await tiedEvent(), tieB=await tiedEvent()
    const old = await items(sub,'?limit=50')
    assert.deepEqual(old.items.slice(-2).map(e=>e.id),[tieA,tieB].sort().reverse())
    const first=await items(sub,'?limit=2')
    const concurrent=await tiedEvent()
    const ids=first.items.map(e=>e.id)
    for(let page=2; ids.length<first.total; page++){
      assert.ok(page<=Math.ceil(first.total/2))
      const next=await items(sub,'?limit=2&page='+page+'&snapshot='+first.snapshot)
      assert.equal(next.total,first.total)
      ids.push(...next.items.map(e=>e.id))
    }
    assert.deepEqual(ids,old.items.map(e=>e.id))
    assert.ok(!ids.includes(concurrent))
    assert.equal((await items(sub)).total,first.total+1)
    await assert.rejects(db.query('UPDATE "AuditLog" SET metadata=metadata WHERE id=$1',[tieA]),e=>e.code==='55000')

    await assign(taskAssignments,[subId])
    assert.equal((await items(user)).total,0)
    await assign('/projects/'+project.id+'/assignments',[])
    assert.equal((await items(sub,'?entity=Project')).total,0)
    await request(admin,'DELETE','/leads/'+lead.id,200)
    assert.equal((await items(sub,'?entity=Lead')).total,0)
    assert.ok((await items(admin,'?entity=Lead')).items.some(e=>e.action==='DELETED'))
    const member='/workspaces/'+space.id+'/members/'+subId
    await request(admin,'PATCH',member+'/role',200,{role:'USER'})
    assert.equal((await items(sub)).total,0)
    await request(admin,'DELETE',member,200)
    await request(sub,'GET','/activity',404)
  } finally {
    try {
      for (const {table,row} of tracked.reverse()) {
        await db.query('DELETE FROM "'+table+'" WHERE id=$1 AND "workspaceId"=$2 AND "ownerId"=$3',[row.id,row.workspaceId,row.ownerId])
      }
      await fixtures.cleanup()
    } finally { await db.end() }
  }
})
