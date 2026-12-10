import { recordAudit } from '../audit/audit.service'
import { prisma } from '../../config/prisma'

import {
  hasPermission,
  PERMISSIONS
} from '../rbac/permissions'

import type {
  UpdateMemberRoleInput
} from './membership.validation'

type MemberAction =
  | { type: 'UPDATE_ROLE'; input: UpdateMemberRoleInput }
  | { type: 'REMOVE' }

export async function manageMember(
  userId: string,
  workspaceId: string,
  memberId: string,
  action: MemberAction
) {
  return prisma.$transaction(async tx => {
    // Serialize membership mutations for this workspace.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Workspace"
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
        id: true,
        role: true
      }
    })

    const permission = action.type === 'UPDATE_ROLE'
      ? PERMISSIONS.MEMBERS_UPDATE_ROLE
      : PERMISSIONS.MEMBERS_REMOVE

    if (!actor || !hasPermission(actor.role, permission)) {
      return { status: 'FORBIDDEN' } as const
    }

    const target = await tx.workspaceMember.findFirst({
      where: {
        id: memberId,
        workspaceId
      },
      select: {
        id: true,
        userId: true,
        role: true
      }
    })

    if (!target) {
      return { status: 'NOT_FOUND' } as const
    }

    const removesAdmin =
      target.role === 'ADMIN' &&
      (
        action.type === 'REMOVE' ||
        (
          action.type === 'UPDATE_ROLE' &&
          action.input.role !== 'ADMIN'
        )
      )

    if (removesAdmin) {
      const adminCount = await tx.workspaceMember.count({
        where: {
          workspaceId,
          role: 'ADMIN'
        }
      })

      if (adminCount <= 1) {
        return { status: 'LAST_ADMIN' } as const
      }
    }

    // Protect the owner's personal workspace membership.
    const workspace = await tx.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { slug: true }
    })

    const isPersonalOwner =
      workspace.slug === `personal-${target.userId}`

    if (
      isPersonalOwner &&
      (
        action.type === 'REMOVE' ||
        (
          action.type === 'UPDATE_ROLE' &&
          action.input.role !== 'ADMIN'
        )
      )
    ) {
      return { status: 'PERSONAL_OWNER' } as const
    }

    // Permanently revoke pending invitations when the
    // sender loses invitation-management permission.
    const losesInvitePermission =
      hasPermission(target.role, PERMISSIONS.MEMBERS_INVITE) &&
      (
        action.type === 'REMOVE' ||
        (
          action.type === 'UPDATE_ROLE' &&
          !hasPermission(
            action.input.role,
            PERMISSIONS.MEMBERS_INVITE
          )
        )
      )

    if (losesInvitePermission) {
      const now = new Date()

      await tx.workspaceInvitation.updateMany({
        where: {
          workspaceId,
          invitedById: target.userId,
          status: 'PENDING',
          expiresAt: { lte: now }
        },
        data: { status: 'EXPIRED' }
      })

      const cancelled = await tx.workspaceInvitation.updateManyAndReturn({
        select: { id: true },
        where: {
          workspaceId,
          invitedById: target.userId,
          status: 'PENDING'
        },
        data: {
          status: 'CANCELLED',
          cancelledAt: now
        }
      })
      for (const invitation of cancelled) {
        await recordAudit(tx, userId, workspaceId, invitation.id, { entity: 'WorkspaceInvitation', action: 'CANCELLED', metadata: {} })
      }
    }

    if (action.type === 'UPDATE_ROLE') {
      if (target.role !== action.input.role) {
        await recordAudit(tx, userId, workspaceId, target.id, {
          entity: 'WorkspaceMember', action: 'ROLE_CHANGED', metadata: { from: target.role, to: action.input.role }
        })
      }
      const member = await tx.workspaceMember.update({
        where: { id: target.id },
        data: {
          role: action.input.role
        },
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
        }
      })

      return {
        status: 'UPDATED',
        data: member
      } as const
    }

    await recordAudit(tx, userId, workspaceId, target.id, {
      entity: 'WorkspaceMember', action: 'REMOVED', metadata: { role: target.role }
    })
    await tx.workspaceMember.delete({
      where: { id: target.id }
    })

    return { status: 'REMOVED' } as const

  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000
  })
}
