import { recordAudit } from '../audit/audit.service'
import { randomUUID } from 'node:crypto'
import { prisma } from '../../config/prisma'

import type {
  CreateWorkspaceInput,
  WorkspaceQueryInput
} from './workspace.validation'

const workspaceSelect = {
  id: true,
  name: true,
  slug: true,
  createdAt: true,
  updatedAt: true
} as const

export async function listWorkspaces(
  userId: string,
  query: WorkspaceQueryInput
) {
  const where = { userId }

  const [memberships, total] = await prisma.$transaction(
    [
      prisma.workspaceMember.findMany({
        where,
        select: {
          role: true,
          createdAt: true,
          workspace: {
            select: workspaceSelect
          }
        },
        orderBy: [
          { createdAt: 'asc' },
          { id: 'asc' }
        ],
        skip: (query.page - 1) * query.limit,
        take: query.limit
      }),

      prisma.workspaceMember.count({ where })
    ],
    {
      isolationLevel: 'RepeatableRead'
    }
  )

  return {
    items: memberships.map(membership => ({
      ...membership.workspace,
      role: membership.role,
      joinedAt: membership.createdAt
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit)
    }
  }
}

export async function createWorkspace(
  userId: string,
  input: CreateWorkspaceInput
) {
  return prisma.$transaction(async tx => {
    const workspace = await tx.workspace.create({
      data: {
        name: input.name,
        slug: 'workspace-' + randomUUID(),
        members: {
          create: {
            userId,
            role: 'ADMIN'
          }
        }
      },
      select: workspaceSelect
    })

    await recordAudit(tx, userId, workspace.id, workspace.id, { entity: 'Workspace', action: 'CREATED', metadata: {} })
    return {
      ...workspace,
      role: 'ADMIN' as const
    }
  })
}

export async function getWorkspace(
  userId: string,
  workspaceId: string
) {
  const membership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId
      }
    },
    select: {
      role: true,
      createdAt: true,
      workspace: {
        select: workspaceSelect
      }
    }
  })

  if (!membership) {
    return null
  }

  return {
    ...membership.workspace,
    role: membership.role,
    joinedAt: membership.createdAt
  }
}
