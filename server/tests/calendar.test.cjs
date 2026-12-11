const test = require('node:test')
const assert = require('node:assert/strict')
const { withTeam } = require('./helpers/notification-team.cjs')

test('Calendar visibility, UTC boundaries and restart-safe reminders', () =>
  withTeam(async ({ admin, sub, user, space, other, subId, userId, request, create, assign, config }) => {
    Object.assign(process.env, config)
    const { prisma } = require('../dist/config/prisma.js')
    const { scanWorkspace } = require('../dist/modules/calendar/reminders.js')
    const { addDays, utcDay } = require('../dist/modules/calendar/dates.js')
    const now = new Date()
    const today = utcDay(now)
    const date = n => addDays(today, n).toISOString()
    const day = n => date(n).slice(0, 10)
    const range = '/calendar?start=' + day(-2) + '&end=' + day(3)
    const get = async (actor, extra = '', ws = space) =>
      (await request(actor, 'GET', range + extra, 200, undefined, ws)).data.items
    const notices = async actor =>
      (await request(actor, 'GET', '/notifications?limit=50', 200)).data.items.filter(n => n.reminderDay)
    const scan = () => scanWorkspace(space.id, now, { ahead: 2, overdue: 1 })
    try {
      const client = await create(admin, 'Client', { name: 'Hidden Company' })
      const project = await create(admin, 'Project', { name: 'Release', clientId: client.id, dueDate: date(1), budget: 89123 })
      const row = { projectId: project.id, priority: 'HIGH' }
      const task = await create(admin, 'Task', { ...row, title: 'Midnight', dueDate: date(0) })
      const late = await create(admin, 'Task', { ...row, title: 'Late', dueDate: new Date(+today - 1).toISOString() })
      for (const status of ['COMPLETED','CANCELLED']) {
        await create(admin, 'Task', { ...row, status, title: 'Closed', dueDate: date(-1) })
      }
      const path = '/tasks/' + task.id
      await assign(path + '/assignments', [userId, subId])
      await assign('/projects/' + project.id + '/assignments', [subId])
      assert.equal((await get(admin)).length, 5)
      assert.deepEqual((await get(user)).map(x => x.id), [task.id])
      assert.equal((await get(sub, '&assigned=me')).length, 2)
      assert.equal((await get(admin, '&assigned=me')).length, 0)
      assert.deepEqual((await get(admin, '&period=overdue')).map(x => x.id), [late.id])
      assert.deepEqual((await get(admin, '&period=today&priority=HIGH')).map(x => x.id), [task.id])
      assert.deepEqual((await get(admin, '&period=upcoming&kind=project')).map(x => x.id), [project.id])
      assert.equal((await get(admin, '&status=COMPLETED')).length, 1)
      assert.equal((await get(admin, '', other)).length, 0)
      await request(user, 'GET', range, 404, undefined, other)
      assert.doesNotMatch(JSON.stringify(await get(sub)), /budget|89123|Hidden Company|ownerId|clientId/)
      for (const query of ['start=2025-01-01&end=2025-02-12','start=2025-02-30&end=2025-03-01',
        'start=2025-01-02&end=2025-01-01','assigned=other','status=UNKNOWN']) {
        await request(admin, 'GET', '/calendar?' + query, 400)
      }
      await request(user, 'PUT', '/notifications/preferences', 200, {
        assignments: true, updates: true, deadlines: false, team: true
      })
      await Promise.all([scan(), scan()])
      await prisma.$disconnect()
      await scan()
      assert.equal((await notices(user)).length, 0)
      assert.equal((await notices(sub)).length, 2)
      assert.deepEqual((await notices(admin)).map(x => x.type).sort(), ['PROJECT_DUE','TASK_DUE','TASK_OVERDUE'])
      await request(admin, 'PATCH', path, 200, { dueDate: date(3) })
      await scan()
      assert.equal((await notices(sub)).length, 1)
      await request(admin, 'PATCH', path, 200, { dueDate: date(-1) })
      await scan()
      assert.ok((await notices(sub)).some(n => n.type === 'TASK_OVERDUE'))
      await assign(path + '/assignments', [userId])
      assert.equal((await get(sub)).length, 1)
      assert.equal((await notices(sub)).length, 1)
      await request(admin, 'PATCH', path, 200, { status: 'COMPLETED' })
      await scan()
      assert.ok(!(await notices(admin)).some(n => n.taskId === task.id))
      await request(admin, 'DELETE', '/workspaces/' + space.id + '/members/' + subId, 200)
      await scan()
      await request(sub, 'GET', range, 404)
      assert.equal(await prisma.notification.count({ where: { memberId: subId } }), 0)
    } finally { await prisma.$disconnect() }
  }))
