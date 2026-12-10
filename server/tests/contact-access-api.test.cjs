const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { parse } = require('dotenv')
const { Client } = require('pg')
const { assertTestDatabase } = require('../dist/config/test-database.js')
const { createFixtureSession } = require('./helpers/workspace-fixtures.cjs')

async function req(method, path, actor, workspace, data) {
  const headers = {}
  if (actor) headers.Authorization = `Bearer ${actor.token}`
  if (workspace) headers['X-Workspace-Id'] = workspace.id
  if (data !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch('http://localhost:5001/api' + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(15000)
  })
  return { status: response.status, body: await response.json() }
}
function check(result, status, label) {
  assert.equal(result.status, status, `${label}: ${JSON.stringify(result.body)}`)
  console.log('PASS: ' + label)
  return result.body
}

test('Contact CRUD, workspace isolation and conversion security', { timeout: 120000 }, async () => {
  const env = parse(readFileSync('.env.test'))
  assert.equal(env.NODE_ENV, 'test')
  assertTestDatabase(env.DATABASE_URL)
  const db = new Client({ connectionString: env.DATABASE_URL })
  await db.connect()
  let fixtures
  const users = [], spaces = []
  const errors = []
  try {
    const identity = (await db.query('SELECT current_database() AS db, current_user AS usr')).rows[0]
    assert.equal(identity.db, 'clientflow_test_db')
    assert.equal(identity.usr, 'clientflow_test_app')
    fixtures = await createFixtureSession()
    async function user(label) { const u = await fixtures.createUser(label); users.push(u.id); return u }
    async function space(u, label) { const w = await fixtures.createWorkspace(u, label + ' ' + fixtures.runId); spaces.push(w.id); return w }
    const admin = await user('contact-admin')
    const sub = await user('contact-sub')
    const employee = await user('contact-employee')
    const foreign = await user('contact-foreign')
    const w = await space(admin, 'Contact Security')
    const other = await space(foreign, 'Foreign Contacts')
    const subId = await fixtures.addMember(w.id, sub.id, 'SUB_ADMIN')
    await fixtures.addMember(w.id, employee.id, 'USER')
    for (const collection of ['leads', 'clients']) {
      const p = '/' + collection
      const a = check(await req('POST', p, admin, w, {name:'Admin Contact'}),201,p+' admin create').data
      const s = check(await req('POST', p, sub, w, {name:'Sub Contact'}),201,p+' sub create').data
      const f = check(await req('POST', p, foreign, other, {name:'Foreign Contact'}),201,p+' foreign create').data
      assert.equal(a.ownerId, admin.id); assert.equal(s.ownerId, sub.id)
      const all = check(await req('GET', p, admin, w),200,p+' admin list')
      assert.deepEqual(new Set(all.data.map(x=>x.id)),new Set([a.id,s.id]))
      assert.equal(all.pagination.total,2)
      const own = check(await req('GET',p,sub,w),200,p+' sub list')
      assert.deepEqual(own.data.map(x=>x.id),[s.id]); assert.equal(own.pagination.total,1)
      const search = check(await req('GET',p+'?search=Admin',sub,w),200,p+' scoped search')
      assert.equal(search.data.length,0); assert.equal(search.pagination.total,0)
      check(await req('GET',p+'/'+s.id,admin,w),200,p+' admin reads sub record')
      check(await req('GET',p+'/'+s.id,sub,w),200,p+' sub own detail')
      check(await req('GET',p+'/'+a.id,sub,w),404,p+' sub other detail denied')
      check(await req('PATCH',p+'/'+a.id,sub,w,{name:'Blocked Change'}),404,p+' sub other update denied')
      check(await req('PATCH',p+'/'+s.id,sub,w,{name:'Sub Updated'}),200,p+' sub own update')
      check(await req('PATCH',p+'/'+s.id,admin,w,{name:'Admin Updated'}),200,p+' admin cross-owner update')
      check(await req('DELETE',p+'/'+s.id,sub,w),403,p+' sub delete denied')
      check(await req('GET',p,employee,w),403,p+' employee list denied')
      check(await req('GET',p+'/'+s.id,employee,w),403,p+' employee detail denied')
      check(await req('POST',p,employee,w,{name:'Blocked Contact'}),403,p+' employee create denied')
      check(await req('PATCH',p+'/'+s.id,employee,w,{name:'Blocked Change'}),403,p+' employee update denied')
      check(await req('DELETE',p+'/'+s.id,employee,w),403,p+' employee delete denied')
      check(await req('GET',p+'/'+f.id,admin,w),404,p+' foreign detail denied')
      check(await req('PATCH',p+'/'+f.id,admin,w,{name:'Blocked Change'}),404,p+' foreign update denied')
      check(await req('DELETE',p+'/'+f.id,admin,w),404,p+' foreign delete denied')
      check(await req('GET',p,null,w),401,p+' anonymous denied')
      const unchanged = check(await req('GET',p+'/'+a.id,admin,w),200,p+' original state').data
      assert.equal(unchanged.name,'Admin Contact')
      const foreignState = check(await req('GET',p+'/'+f.id,foreign,other),200,p+' foreign state').data
      assert.equal(foreignState.name,'Foreign Contact')
      check(await req('DELETE',p+'/'+s.id,admin,w),200,p+' admin delete')
      check(await req('GET',p+'/'+s.id,admin,w),404,p+' deleted record absent')
    }
    const makeLead = async (u, ws, status) => check(await req('POST','/leads',u,ws,{name:'Conversion Contact',status}),201,'conversion fixture').data
    const a = await makeLead(admin,w,'WON')
    const s = await makeLead(sub,w,'WON')
    const n = await makeLead(sub,w,'NEW')
    const f = await makeLead(foreign,other,'WON')
    const convert = (u,ws,l) => req('POST','/clients/convert-lead',u,ws,{leadId:l.id})
    check(await convert(sub,w,a),404,'sub cannot convert other owner lead')
    check(await convert(employee,w,s),403,'employee conversion denied')
    check(await convert(admin,w,f),404,'foreign conversion denied')
    check(await convert(sub,w,n),400,'non-WON conversion denied')
    check(await convert(null,w,s),401,'anonymous conversion denied')
    const c = check(await convert(sub,w,s),201,'sub own conversion').data
    assert.equal(c.leadId,s.id); assert.equal(c.ownerId,sub.id); assert.equal(c.status,'ACTIVE')
    check(await convert(sub,w,s),409,'duplicate conversion denied')
    const another = await makeLead(sub,w,'WON')
    const results = await Promise.all([convert(admin,w,another),convert(admin,w,another)])
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409])
    console.log('PASS: concurrent admin cross-owner conversion')
    const count = await db.query('SELECT COUNT(*)::int AS n FROM "Client" WHERE "leadId"=$1 AND "workspaceId"=$2',[another.id,w.id])
    assert.equal(count.rows[0].n,1)

    const waitingLead = await makeLead(sub, w, 'WON')
    const leadState = () => db.query(
      'SELECT * FROM "Lead" WHERE id=$1 AND "workspaceId"=$2', [waitingLead.id, w.id]
    )
    const original = (await leadState()).rows
    assert.equal(original.length, 1)
    for (const action of ['downgrade', 'remove']) {
      await db.query('BEGIN')
      let pending
      try {
        await db.query("SET LOCAL lock_timeout = '3s'")
        const locked = await db.query('SELECT id FROM "Workspace" WHERE id=$1 FOR UPDATE', [w.id])
        assert.equal(locked.rowCount, 1)
        const change = action === 'downgrade'
          ? 'UPDATE "WorkspaceMember" SET role=\'USER\' WHERE id=$1 AND "workspaceId"=$2'
          : 'DELETE FROM "WorkspaceMember" WHERE id=$1 AND "workspaceId"=$2'
        assert.equal((await db.query(change, [subId, w.id])).rowCount, 1)
        pending = convert(sub, w, waitingLead)
        // READ COMMITTED also gives each lock-observation query a fresh snapshot.
        const deadline = Date.now() + 3000
        for (;;) {
          await db.query('SELECT pg_stat_clear_snapshot()')
          const waiting = await db.query(
            'SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user ' +
            'AND pg_backend_pid()=ANY(pg_blocking_pids(pid)) AND query ILIKE \'%Workspace%FOR UPDATE%\''
          )
          if (waiting.rowCount === 1) break
          assert.ok(Date.now() < deadline, 'Conversion did not reach the workspace lock')
          await new Promise(resolve => setTimeout(resolve, 15))
        }
        await db.query('COMMIT')
        check(await pending, 403, action + ' prevents waiting conversion')
      } finally {
        await db.query('ROLLBACK')
        if (pending) await pending
      }
      assert.deepEqual((await leadState()).rows, original)
      const clients = await db.query('SELECT id FROM "Client" WHERE "leadId"=$1 AND "workspaceId"=$2', [waitingLead.id, w.id])
      assert.equal(clients.rowCount, 0)
      if (action === 'downgrade') {
        check(await req('PATCH', '/workspaces/' + w.id + '/members/' + subId + '/role',
          admin, w, { role: 'SUB_ADMIN' }), 200, 'restore tracked member for removal case')
      }
    }
  } catch (error) { errors.push(error) }
  finally {
    try {
      // Only fresh, tracked fixture workspaces and fixture owners are eligible.
      await db.query('BEGIN')
      for (const table of ['Client','Lead']) {
        const unexpected = await db.query(`SELECT id FROM "${table}" WHERE "workspaceId"=ANY($1::text[]) AND NOT ("ownerId"=ANY($2::text[]))`,[spaces,users])
        assert.equal(unexpected.rowCount,0,'Unexpected fixture owner')
        await db.query(`DELETE FROM "${table}" WHERE "workspaceId"=ANY($1::text[]) AND "ownerId"=ANY($2::text[])`,[spaces,users])
      }
      await db.query('COMMIT')
      if (fixtures) await fixtures.cleanup()
    } catch (error) { errors.push(error); await db.query('ROLLBACK').catch(()=>{}) }
    await db.end()
  }
  if (errors.length) throw new AggregateError(errors,'Contact security test failed')
})
