const test = require('node:test')
const assert = require('node:assert/strict')

const {
  PERMISSIONS,
  hasPermission,
  getPermissions,
  isWorkspaceRole
} = require('../dist/modules/rbac/permissions.js')

const {
  requirePermission
} = require('../dist/middlewares/permission.middleware.js')

const expected = {
  ADMIN: Object.values(PERMISSIONS),

  SUB_ADMIN: [
    'workspace:read',
    'members:read',
    'crm:read-assigned',
    'crm:create',
    'contacts:convert',
    'contacts:create',
    'contacts:read-own',
    'contacts:update-own',
    'crm:update-assigned',
    'assignments:manage-scoped',
    'task:update-assigned-status'
  ],

  USER: [
    'workspace:read',
    'crm:read-assigned',
    'task:update-assigned-status'
  ]
}

for (const [role, allowed] of Object.entries(expected)) {
  test(`${role}: complete permission matrix`, () => {
    assert.equal(isWorkspaceRole(role), true)

    assert.deepEqual(
      getPermissions(role).sort(),
      [...allowed].sort()
    )

    for (const permission of Object.values(PERMISSIONS)) {
      assert.equal(
        hasPermission(role, permission),
        allowed.includes(permission),
        `${role}: ${permission}`
      )
    }
  })
}

test('Invalid roles are denied all permissions', () => {
  const invalidRoles = [
    undefined, null, '', 'admin', 'SUPER_ADMIN',
    'OWNER', '__proto__', 'constructor', 123, {}
  ]

  for (const role of invalidRoles) {
    assert.equal(isWorkspaceRole(role), false)
    assert.deepEqual(getPermissions(role), [])

    for (const permission of Object.values(PERMISSIONS)) {
      assert.equal(hasPermission(role, permission), false)
    }
  }
})

test('Unknown permissions are denied', () => {
  for (const role of Object.keys(expected)) {
    assert.equal(
      hasPermission(role, 'unknown:permission'),
      false
    )
  }
})

test('Returned permissions cannot mutate role policy', () => {
  const permissions = getPermissions('USER')

  permissions.push(PERMISSIONS.MEMBERS_REMOVE)

  assert.equal(
    hasPermission('USER', PERMISSIONS.MEMBERS_REMOVE),
    false
  )
})

function invokeMiddleware(locals, permission) {
  const result = {
    status: 200,
    body: null,
    nextCalls: 0
  }

  const res = {
    locals,

    status(code) {
      result.status = code
      return this
    },

    json(body) {
      result.body = body
      return this
    }
  }

  requirePermission(permission)(
    {},
    res,
    () => { result.nextCalls++ }
  )

  return result
}

test('Middleware rejects missing authentication', () => {
  const result = invokeMiddleware(
    { workspaceId: 'workspace-1', workspaceRole: 'ADMIN' },
    PERMISSIONS.WORKSPACE_READ
  )

  assert.equal(result.status, 401)
  assert.equal(result.nextCalls, 0)
  assert.equal(result.body.success, false)
})

test('Middleware rejects missing workspace context', () => {
  const result = invokeMiddleware(
    { userId: 'user-1', workspaceRole: 'ADMIN' },
    PERMISSIONS.WORKSPACE_READ
  )

  assert.equal(result.status, 403)
  assert.equal(result.nextCalls, 0)
})

test('Middleware denies unauthorized roles', () => {
  for (const role of ['USER', 'SUB_ADMIN', undefined, 'OWNER']) {
    const result = invokeMiddleware(
      {
        userId: 'user-1',
        workspaceId: 'workspace-1',
        workspaceRole: role
      },
      PERMISSIONS.MEMBERS_REMOVE
    )

    assert.equal(result.status, 403)
    assert.equal(result.nextCalls, 0)
    assert.equal(result.body.success, false)
  }
})

test('Middleware allows authorized roles', () => {
  for (const role of Object.keys(expected)) {
    const result = invokeMiddleware(
      {
        userId: 'user-1',
        workspaceId: 'workspace-1',
        workspaceRole: role
      },
      PERMISSIONS.WORKSPACE_READ
    )

    assert.equal(result.status, 200)
    assert.equal(result.nextCalls, 1)
    assert.equal(result.body, null)
  }
})
