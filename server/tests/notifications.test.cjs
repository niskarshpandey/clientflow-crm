const test = require('node:test')
const assert = require('node:assert/strict')
const { withTeam } = require('./helpers/notification-team.cjs')

test('Private alerts follow current assignments, preferences and membership lifetimes', () =>
  withTeam(async ({ admin, sub, user, space, other, subId, userId, request, create, assign, fixtures, config }) => {
    const base = '/notifications'
    const get = async (actor, suffix = '', ws = space) =>
      (await request(actor, 'GET', base + suffix, 200, undefined, ws)).data
    const patch = (actor, suffix, body, code = 200) => request(actor, 'PATCH', base + suffix, code, body)
    const client = await create(admin, 'Client', { name: 'Private client' })
    const project = await create(admin, 'Project', { name: 'Private project', clientId: client.id })
    const task = await create(admin, 'Task', { title: 'Private task', projectId: project.id })
    const path = '/tasks/' + task.id
    await assign(path + '/assignments', [userId, subId])
    await assign(path + '/assignments', [userId, subId])
    await assign('/projects/' + project.id + '/assignments', [subId])
    assert.equal((await get(admin)).total, 0)
    assert.equal((await get(sub)).total, 2)
    assert.equal((await get(user)).total, 1)
    const alert = (await get(user)).items[0]
    assert.equal(alert.type, 'TASK_ASSIGNED')
    assert.equal(alert.taskId, task.id)
    assert.ok(!JSON.stringify(alert).includes('Private'))
    const read = '/' + alert.id + '/read'
    await patch(admin, read, {}, 404)
    await patch(sub, read, {}, 404)
    await request(user, 'GET', base, 404, undefined, other)
    assert.equal((await get(admin, '', other)).total, 0)
    await patch(user, read, {})
    assert.equal((await get(user, '/unread-count')).unreadCount, 0)
    await patch(user, read, { read: false })
    assert.equal((await get(user, '?unread=true')).total, 1)
    await patch(user, '/read-all', {})
    assert.equal((await get(user)).unreadCount, 0)
    assert.equal((await get(sub)).unreadCount, 2)
    for (const suffix of ['?limit=51','?page=0','?memberId=' + subId]) {
      await request(user, 'GET', base + suffix, 400)
    }
    const preferences = { assignments: false, team: false, updates: false, deadlines: false }
    await request(user, 'PUT', base + '/preferences', 400, { ...preferences, security: false })
    await request(user, 'PUT', base + '/preferences', 200, preferences)
    assert.deepEqual(await get(user, '/preferences'), preferences)
    await request(admin, 'PATCH', path, 200, { status: 'IN_PROGRESS' })
    assert.equal((await get(user)).total, 1)
    assert.equal((await get(sub)).items[0].type, 'TASK_STATUS')
    await request(admin, 'PATCH', '/projects/' + project.id, 200, { status: 'IN_PROGRESS' })
    assert.equal((await get(sub)).items[0].type, 'PROJECT_STATUS')
    Object.assign(process.env, config)
    const { prisma } = require('../dist/config/prisma.js')
    const { notifyAssignment } = require('../dist/modules/notifications/service.js')
    try {
      await assert.rejects(prisma.$transaction(async tx => {
        const issue = () => notifyAssignment(tx, space.id, admin.id, 'task', task.id, 999, [subId])
        await issue()
        await issue()
        assert.equal(await tx.notification.count({ where: { memberId: subId } }), 5)
        throw new Error('rollback marker')
      }), /rollback marker/)
    } finally { await prisma.$disconnect() }
    assert.equal((await get(sub)).total, 4)
    await assign(path + '/assignments', [subId])
    await patch(user, read, {}, 404)
    assert.equal((await get(user)).total, 0)
    await request(admin, 'DELETE', path, 200)
    assert.equal((await get(sub)).total, 2)
    const member = '/workspaces/' + space.id + '/members/' + userId
    await request(admin, 'PATCH', member + '/role', 200, { role: 'SUB_ADMIN' })
    assert.equal((await get(user)).items[0].type, 'ROLE_CHANGED')
    await request(admin, 'DELETE', member, 200)
    await request(user, 'GET', base, 404)
    await fixtures.addMember(space.id, user.id, 'USER')
    assert.equal((await get(user)).total, 0)
    assert.equal((await get(user, '/preferences')).updates, true)
  }))
