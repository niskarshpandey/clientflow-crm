import type {
  AssignmentRole
} from '../types/assignment'

export function getAssignmentPermissions(
  role: AssignmentRole | null | undefined
) {
  const isAdmin = role === 'ADMIN'
  const isSubAdmin = role === 'SUB_ADMIN'
  const isEmployee = role === 'USER'

  return {
    isAdmin,
    isSubAdmin,
    isEmployee,

    canCreate: isAdmin || isSubAdmin,
    canEditProject: isAdmin || isSubAdmin,
    canEditTask: isAdmin || isSubAdmin,

    canDelete: isAdmin,

    canManageAssignments: isAdmin || isSubAdmin,

    canUpdateTaskStatus:
      isAdmin || isSubAdmin || isEmployee,

    canViewAllResources: isAdmin
  }
}

export function canAssignMember(
  actorRole: AssignmentRole,
  targetRole: AssignmentRole
): boolean {
  if (actorRole === 'ADMIN') {
    return ['ADMIN', 'SUB_ADMIN', 'USER'].includes(targetRole)
  }

  return actorRole === 'SUB_ADMIN' && targetRole === 'USER'
}