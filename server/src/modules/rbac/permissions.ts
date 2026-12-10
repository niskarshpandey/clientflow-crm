export const PERMISSIONS = {
  WORKSPACE_READ: 'workspace:read',
  WORKSPACE_UPDATE: 'workspace:update',

  MEMBERS_READ: 'members:read',
  MEMBERS_INVITE: 'members:invite',
  MEMBERS_UPDATE_ROLE: 'members:update-role',
  MEMBERS_REMOVE: 'members:remove',

  CRM_READ_ALL: 'crm:read-all',
  CRM_READ_ASSIGNED: 'crm:read-assigned',
  CRM_CREATE: 'crm:create',
  CRM_UPDATE_ALL: 'crm:update-all',
  CRM_UPDATE_ASSIGNED: 'crm:update-assigned',
  CRM_DELETE: 'crm:delete',
  FINANCIAL_READ: 'financial:read',
  FINANCIAL_WRITE: 'financial:write',

  CONTACTS_READ_ALL: 'contacts:read-all',
  CONTACTS_READ_OWN: 'contacts:read-own',
  CONTACTS_CREATE: 'contacts:create',
  CONTACTS_UPDATE_ALL: 'contacts:update-all',
  CONTACTS_UPDATE_OWN: 'contacts:update-own',
  CONTACTS_DELETE: 'contacts:delete',
  CONTACTS_CONVERT: 'contacts:convert',

  ASSIGNMENTS_MANAGE_ALL: 'assignments:manage-all',
  ASSIGNMENTS_MANAGE_SCOPED: 'assignments:manage-scoped',

  TASK_UPDATE_ASSIGNED_STATUS: 'task:update-assigned-status'
} as const

export type Permission =
  typeof PERMISSIONS[keyof typeof PERMISSIONS]

export type WorkspaceRole =
  'ADMIN' | 'SUB_ADMIN' | 'USER'

const ROLE_PERMISSIONS: Readonly<
  Record<WorkspaceRole, readonly Permission[]>
> = {
  ADMIN: Object.values(PERMISSIONS),

  SUB_ADMIN: [
    PERMISSIONS.WORKSPACE_READ,
    PERMISSIONS.MEMBERS_READ,
    PERMISSIONS.CRM_READ_ASSIGNED,
    PERMISSIONS.CRM_CREATE,
    PERMISSIONS.CRM_UPDATE_ASSIGNED,
    PERMISSIONS.CONTACTS_READ_OWN,
    PERMISSIONS.CONTACTS_CREATE,
    PERMISSIONS.CONTACTS_UPDATE_OWN,
    PERMISSIONS.CONTACTS_CONVERT,
    PERMISSIONS.ASSIGNMENTS_MANAGE_SCOPED,
    PERMISSIONS.TASK_UPDATE_ASSIGNED_STATUS
  ],

  USER: [
    PERMISSIONS.WORKSPACE_READ,
    PERMISSIONS.CRM_READ_ASSIGNED,
    PERMISSIONS.TASK_UPDATE_ASSIGNED_STATUS
  ]
}

export function isWorkspaceRole(
  value: unknown
): value is WorkspaceRole {
  return value === 'ADMIN' ||
    value === 'SUB_ADMIN' ||
    value === 'USER'
}

export function hasPermission(
  role: unknown,
  permission: Permission
): boolean {
  if (!isWorkspaceRole(role)) {
    return false
  }

  return ROLE_PERMISSIONS[role].includes(permission)
}

export function getPermissions(
  role: unknown
): Permission[] {
  if (!isWorkspaceRole(role)) {
    return []
  }

  return [...ROLE_PERMISSIONS[role]]
}
