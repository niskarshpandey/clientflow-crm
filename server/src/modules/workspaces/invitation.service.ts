import { recordAudit } from '../audit/audit.service'
import { prisma } from '../../config/prisma'
import {
  hasPermission,
  PERMISSIONS
} from '../rbac/permissions'

import {
  generateInvitationToken
} from './invitation-token'

import type {
  CreateInvitationInput
} from './invitation.validation'

const invitationSelect = {
  id: true,
  workspaceId: true,
  email: true,
  role: true,
  status: true,
  invitedById: true,
  acceptedById: true,
  expiresAt: true,
  acceptedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true
} as const

type InvitationAction =
  | {
      type: 'CREATE'
      input: CreateInvitationInput
    }
  | {
      type: 'LIST'
      page: number
      limit: number
    }
  | {
      type: 'CANCEL'
      invitationId: string
    }

export async function manageInvitation(
  userId: string,
  workspaceId: string,
  action: InvitationAction
) {
  return prisma.$transaction(async tx => {
    const locked = await tx.$queryRaw<
      { id: string; slug: string; name: string }[]
    >`
      SELECT id, slug, name
      FROM "Workspace"
      WHERE id = ${workspaceId}
      FOR UPDATE
    `

    if (locked.length !== 1) {
      return { status: 'NOT_FOUND' } as const
    }

    const actor = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      },
      select: {
        role: true
      }
    })

    if (
      !actor ||
      !hasPermission(
        actor.role,
        PERMISSIONS.MEMBERS_INVITE
      )
    ) {
      return { status: 'FORBIDDEN' } as const
    }

    if (locked[0].slug.startsWith('personal-')) {
      return { status: 'PERSONAL_WORKSPACE' } as const
    }

    const now = new Date()

    await tx.workspaceInvitation.updateMany({
      where: {
        workspaceId,
        status: 'PENDING',
        expiresAt: {
          lte: now
        }
      },
      data: {
        status: 'EXPIRED'
      }
    })

    if (action.type === 'LIST') {
      const where = { workspaceId }

      const items = await tx.workspaceInvitation.findMany({
        where,
        select: invitationSelect,
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' }
        ],
        skip: (action.page - 1) * action.limit,
        take: action.limit
      })

      const total = await tx.workspaceInvitation.count({
        where
      })

      return {
        status: 'LISTED',
        data: {
          items,
          pagination: {
            page: action.page,
            limit: action.limit,
            total,
            totalPages: Math.ceil(total / action.limit)
          }
        }
      } as const
    }

    if (action.type === 'CREATE') {
      const { email, role } = action.input

      const existingMember = await tx.workspaceMember.findFirst({
        where: {
          workspaceId,
          user: {
            email: {
              equals: email,
              mode: 'insensitive'
            }
          }
        },
        select: {
          id: true
        }
      })

      if (existingMember) {
        return { status: 'ALREADY_MEMBER' } as const
      }

      const pending = await tx.workspaceInvitation.findFirst({
        where: {
          workspaceId,
          email,
          status: 'PENDING'
        },
        select: {
          id: true
        }
      })

      if (pending) {
        return { status: 'ALREADY_INVITED' } as const
      }

      const {
        token,
        tokenHash,
        expiresAt
      } = generateInvitationToken(now)

      const invitation = await tx.workspaceInvitation.create({
        data: {
          workspaceId,
          email,
          role,
          tokenHash,
          invitedById: userId,
          createdAt: now,
          expiresAt
        },
        select: invitationSelect
      })

      await recordAudit(tx, userId, workspaceId, invitation.id, {
        entity: 'WorkspaceInvitation', action: 'INVITED', metadata: { role: invitation.role }
      })
      return {
        status: 'CREATED',
        data: invitation,
        workspaceName: locked[0].name,
        token
      } as const
    }

    const invitation = await tx.workspaceInvitation.findFirst({
      where: {
        id: action.invitationId,
        workspaceId
      },
      select: {
        id: true,
        status: true
      }
    })

    if (!invitation) {
      return { status: 'NOT_FOUND' } as const
    }

    if (invitation.status !== 'PENDING') {
      return { status: 'NOT_PENDING' } as const
    }

    const cancelled = await tx.workspaceInvitation.update({
      where: {
        id: invitation.id
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: now
      },
      select: invitationSelect
    })

    await recordAudit(tx, userId, workspaceId, cancelled.id, { entity: 'WorkspaceInvitation', action: 'CANCELLED', metadata: {} })
    return {
      status: 'CANCELLED',
      data: cancelled
    } as const
  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000
  })
}
