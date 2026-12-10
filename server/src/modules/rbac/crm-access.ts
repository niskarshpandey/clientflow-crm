import type { Prisma } from '../../generated/prisma/client'

import {
  hasPermission,
  PERMISSIONS
} from './permissions'

export interface CrmAccessContext {
  workspaceId: string
  memberId: string
  role: unknown
}

export class CrmAccessError extends Error {
  readonly statusCode = 403
  readonly code = 'FORBIDDEN'

  constructor(message = 'You do not have permission to access this resource') {
    super(message)
    this.name = 'CrmAccessError'
  }
}

export async function resolveCrmAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string
): Promise<CrmAccessContext> {
  const member = await tx.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId
      }
    },
    select: {
      id: true,
      role: true
    }
  })

  if (!member) {
    throw new CrmAccessError()
  }

  return {
    workspaceId,
    memberId: member.id,
    role: member.role
  }
}

export function projectReadScope(
  context: CrmAccessContext
): Prisma.ProjectWhereInput {
  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_READ_ALL
  )) {
    return {
      workspaceId: context.workspaceId
    }
  }

  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_READ_ASSIGNED
  )) {
    return {
      workspaceId: context.workspaceId,
      assignments: {
        some: {
          workspaceId: context.workspaceId,
          memberId: context.memberId
        }
      }
    }
  }

  throw new CrmAccessError()
}

export function taskReadScope(
  context: CrmAccessContext
): Prisma.TaskWhereInput {
  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_READ_ALL
  )) {
    return {
      workspaceId: context.workspaceId
    }
  }

  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_READ_ASSIGNED
  )) {
    return {
      workspaceId: context.workspaceId,
      assignments: {
        some: {
          workspaceId: context.workspaceId,
          memberId: context.memberId
        }
      }
    }
  }

  throw new CrmAccessError()
}

export function projectUpdateScope(
  context: CrmAccessContext
): Prisma.ProjectWhereInput {
  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_UPDATE_ALL
  )) {
    return {
      workspaceId: context.workspaceId
    }
  }

  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_UPDATE_ASSIGNED
  )) {
    return projectReadScope(context)
  }

  throw new CrmAccessError()
}

export function taskUpdateScope(
  context: CrmAccessContext,
  statusOnly: boolean
): Prisma.TaskWhereInput {
  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_UPDATE_ALL
  )) {
    return {
      workspaceId: context.workspaceId
    }
  }

  if (hasPermission(
    context.role,
    PERMISSIONS.CRM_UPDATE_ASSIGNED
  )) {
    return taskReadScope(context)
  }

  if (
    statusOnly &&
    hasPermission(
      context.role,
      PERMISSIONS.TASK_UPDATE_ASSIGNED_STATUS
    )
  ) {
    return taskReadScope(context)
  }

  throw new CrmAccessError()
}

export function requireCrmCreate(
  context: CrmAccessContext
): void {
  if (!hasPermission(
    context.role,
    PERMISSIONS.CRM_CREATE
  )) {
    throw new CrmAccessError()
  }
}

export function requireCrmDelete(
  context: CrmAccessContext
): void {
  if (!hasPermission(
    context.role,
    PERMISSIONS.CRM_DELETE
  )) {
    throw new CrmAccessError()
  }
}

export function isTaskStatusOnlyUpdate(
  input: Record<string, unknown>
): boolean {
  const keys = Object.keys(input)

  return (
    keys.length === 1 &&
    keys[0] === 'status' &&
    typeof input.status === 'string'
  )
}