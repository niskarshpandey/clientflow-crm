const test = require('node:test')
const assert = require('node:assert/strict')

const {
  CrmAccessError,
  resolveCrmAccess,
  projectReadScope,
  taskReadScope,
  projectUpdateScope,
  taskUpdateScope,
  requireCrmCreate,
  requireCrmDelete,
  isTaskStatusOnlyUpdate
} = require('../dist/modules/rbac/crm-access.js')

const context = role => ({
  workspaceId: 'workspace-a',
  memberId: 'member-a',
  role
})

const workspaceScope = {
  workspaceId: 'workspace-a'
}

const assignedScope = {
  workspaceId: 'workspace-a',
  assignments: {
    some: {
      workspaceId: 'workspace-a',
      memberId: 'member-a'
    }
  }
}

test('Admin reads all workspace projects and tasks', () => {
  assert.deepEqual(
    projectReadScope(context('ADMIN')),
    workspaceScope
  )

  assert.deepEqual(
    taskReadScope(context('ADMIN')),
    workspaceScope
  )
})

for (const role of ['SUB_ADMIN', 'USER']) {
  test(`${role}: project visibility is assignment scoped`, () => {
    assert.deepEqual(
      projectReadScope(context(role)),
      assignedScope
    )
  })

  test(`${role}: task visibility is assignment scoped`, () => {
    assert.deepEqual(
      taskReadScope(context(role)),
      assignedScope
    )
  })
}

test('Admin can update all workspace projects and tasks', () => {
  assert.deepEqual(
    projectUpdateScope(context('ADMIN')),
    workspaceScope
  )

  assert.deepEqual(
    taskUpdateScope(context('ADMIN'), false),
    workspaceScope
  )
})

test('Sub Admin updates assigned resources only', () => {
  assert.deepEqual(
    projectUpdateScope(context('SUB_ADMIN')),
    assignedScope
  )

  assert.deepEqual(
    taskUpdateScope(context('SUB_ADMIN'), false),
    assignedScope
  )
})

test('Employee cannot update project details', () => {
  assert.throws(
    () => projectUpdateScope(context('USER')),
    CrmAccessError
  )
})

test('Employee can update assigned task status', () => {
  assert.deepEqual(
    taskUpdateScope(context('USER'), true),
    assignedScope
  )
})

test('Employee cannot update other task fields', () => {
  assert.throws(
    () => taskUpdateScope(context('USER'), false),
    CrmAccessError
  )
})

test('Only Admin and Sub Admin can create CRM records', () => {
  assert.doesNotThrow(
    () => requireCrmCreate(context('ADMIN'))
  )

  assert.doesNotThrow(
    () => requireCrmCreate(context('SUB_ADMIN'))
  )

  assert.throws(
    () => requireCrmCreate(context('USER')),
    CrmAccessError
  )
})

test('Only Admin can delete CRM records', () => {
  assert.doesNotThrow(
    () => requireCrmDelete(context('ADMIN'))
  )

  for (const role of ['SUB_ADMIN', 'USER']) {
    assert.throws(
      () => requireCrmDelete(context(role)),
      CrmAccessError
    )
  }
})

test('Invalid roles fail closed', () => {
  for (const role of [
    null, undefined, '', 'OWNER', 'admin', '__proto__'
  ]) {
    const actor = context(role)

    assert.throws(
      () => projectReadScope(actor),
      CrmAccessError
    )

    assert.throws(
      () => taskReadScope(actor),
      CrmAccessError
    )

    assert.throws(
      () => projectUpdateScope(actor),
      CrmAccessError
    )

    assert.throws(
      () => taskUpdateScope(actor, true),
      CrmAccessError
    )

    assert.throws(
      () => requireCrmCreate(actor),
      CrmAccessError
    )

    assert.throws(
      () => requireCrmDelete(actor),
      CrmAccessError
    )
  }
})

test('Status-only update rejects additional fields', () => {
  assert.equal(
    isTaskStatusOnlyUpdate({ status: 'COMPLETED' }),
    true
  )

  for (const payload of [
    {},
    { title: 'Changed' },
    { status: 'COMPLETED', title: 'Changed' },
    { status: 'COMPLETED', projectId: 'other' },
    { status: 'COMPLETED', ownerId: 'other' },
    { status: null }
  ]) {
    assert.equal(
      isTaskStatusOnlyUpdate(payload),
      false
    )
  }
})

test('Access context uses current database membership', async () => {
  const tx = {
    workspaceMember: {
      async findUnique(query) {
        assert.deepEqual(
          query.where.workspaceId_userId,
          {
            workspaceId: 'workspace-a',
            userId: 'user-a'
          }
        )

        return {
          id: 'member-a',
          role: 'USER'
        }
      }
    }
  }

  const result = await resolveCrmAccess(
    tx, 'user-a', 'workspace-a'
  )

  assert.deepEqual(result, context('USER'))
})

test('Removed workspace members are denied access', async () => {
  const tx = {
    workspaceMember: {
      async findUnique() {
        return null
      }
    }
  }

  await assert.rejects(
    () => resolveCrmAccess(
      tx, 'user-a', 'workspace-a'
    ),
    CrmAccessError
  )
})