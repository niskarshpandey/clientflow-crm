import { recordAudit } from '../audit/audit.service'
﻿import { prisma } from '../../config/prisma'

import {
  hasPermission,
  PERMISSIONS
} from '../rbac/permissions'

import type {
  RenameWorkspaceInput,
  MemberQueryInput
} from './team.validation'

export async function renameWorkspace(
  userId: string,
  workspaceId: string,
  input: RenameWorkspaceInput
) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId} FOR UPDATE`
    const membership = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      },
      select: { role: true }
    })

    if (!membership ||
        !hasPermission(
          membership.role,
          PERMISSIONS.WORKSPACE_UPDATE
        )) {
      return null
    }

    const workspace = await tx.workspace.update({
      where: { id: workspaceId },
      data: { name: input.name },
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        updatedAt: true
      }
    })

    await recordAudit(tx, userId, workspaceId, workspace.id, { entity: 'Workspace', action: 'RENAMED', metadata: {} })
    return {
      ...workspace,
      role: membership.role
    }
  }, {
    isolationLevel: 'ReadCommitted'
  })
}

export async function listMembers(
  userId: string,
  workspaceId: string,
  query: MemberQueryInput
) {
  return prisma.$transaction(async tx => {
    const membership = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      },
      select: { role: true }
    })

    if (!membership ||
        !hasPermission(
          membership.role,
          PERMISSIONS.MEMBERS_READ
        )) {
      return null
    }

    const where = { workspaceId }

    const members = await tx.workspaceMember.findMany({
      where,
      select: {
        id: true,
        userId: true,
        role: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      },
      orderBy: [
        { createdAt: 'asc' },
        { id: 'asc' }
      ],
      skip: (query.page - 1) * query.limit,
      take: query.limit
    })

    const total = await tx.workspaceMember.count({
      where
    })

    return {
      items: members,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit)
      }
    }
  }, {
    isolationLevel: 'RepeatableRead'
  })
}
