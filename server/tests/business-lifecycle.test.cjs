const test = require('node:test')
const assert = require('node:assert/strict')
const { withTeam } = require('./helpers/notification-team.cjs')

test('Verified onboarding through conversion, deadlines, delivery and employee offboarding', () =>
  withTeam(async ({ admin, fixtures, space, request, create, assign, config, track }) => {
    const employee = await fixtures.createUser('delivery-employee')
    await fixtures.verifyEmail(admin)
    await fixtures.verifyEmail(employee)
    const invite = await fixtures.createInvitation(admin, space.id, employee, 'SUB_ADMIN')
    assert.equal(invite.status, 201)
    const accepted = await request(employee, 'POST', '/workspaces/invitations/accept', 200,
      { token: invite.body.data.token })
    const member = accepted.data.id
    const membership = '/workspaces/' + space.id + '/members/' + member
    await request(admin, 'PATCH', membership + '/role', 200, { role: 'USER' })
    const lead = await create(admin, 'Lead', { name: 'Delivery Pilot', value: 91234 })
    for (const status of ['QUALIFIED', 'WON']) {
      await request(admin, 'PATCH', '/leads/' + lead.id, 200, { status })
    }
    const client = (await request(admin, 'POST', '/clients/convert-lead', 201, { leadId: lead.id })).data
    track('Client', client)
    assert.equal(client.leadId, lead.id)
    const dueDate = new Date().toISOString()
    const project = await create(admin, 'Project', { name: 'Pilot launch', clientId: client.id, budget: 91234, dueDate })
    await assign('/projects/' + project.id + '/assignments', [member])
    const task = await create(admin, 'Task', { title: 'Hand over pilot', projectId: project.id, dueDate })
    await assign('/tasks/' + task.id + '/assignments', [member])
    await request(employee, 'PATCH', '/tasks/' + task.id, 200, { status: 'IN_PROGRESS' })
    const day = dueDate.slice(0, 10)
    const range = '/calendar?start=' + day + '&end=' + day
    const calendar = await request(employee, 'GET', range, 200)
    assert.deepEqual(calendar.data.items.map(item => item.id).sort(), [project.id, task.id].sort())
    assert.doesNotMatch(JSON.stringify(calendar), /91234\.00|budget|Delivery Pilot/)
    Object.assign(process.env, config)
    const { prisma } = require('../dist/config/prisma.js')
    const { scanWorkspace } = require('../dist/modules/calendar/reminders.js')
    try {
      await scanWorkspace(space.id, new Date(dueDate), { ahead: 2, overdue: 1 })
      const inbox = (await request(employee, 'GET', '/notifications', 200)).data
      assert.deepEqual(inbox.items.map(n => n.type).sort(),
        ['PROJECT_ASSIGNED', 'PROJECT_DUE', 'ROLE_CHANGED', 'TASK_ASSIGNED', 'TASK_DUE'])
      assert.ok((await request(admin, 'GET', '/notifications', 200)).data.items.some(n => n.type === 'INVITATION_ACCEPTED'))
      const history = (await request(admin, 'GET', '/activity?limit=50', 200)).data.items
      assert.ok(history.some(e => e.entityId === lead.id && e.action === 'CONVERTED'))
      assert.ok(history.some(e => e.entityId === task.id && e.actor.id === employee.id && e.actor.role === 'USER'))
      await request(employee, 'PATCH', '/tasks/' + task.id, 200, { status: 'COMPLETED' })
      await request(admin, 'DELETE', membership, 200)
      for (const path of [range, '/notifications', '/activity', '/tasks/' + task.id, '/projects/' + project.id]) {
        await request(employee, 'GET', path, 404)
      }
      assert.equal(await prisma.notification.count({ where: { memberId: member } }), 0)
      assert.ok((await request(admin, 'GET', '/activity?actor=' + employee.id, 200)).data.items
        .some(e => e.entityId === task.id && e.metadata.to === 'COMPLETED'))
    } finally { await prisma.$disconnect() }
  }))
