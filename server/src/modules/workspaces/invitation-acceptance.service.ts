import { recordAudit } from '../audit/audit.service'
import { createHash } from 'node:crypto'
import { prisma } from '../../config/prisma'

import {
  hasPermission,
  PERMISSIONS
} from '../rbac/permissions'

export async function acceptInvitation(
  userId: string,
  tokenVersion: number,
  token: string
) {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return { status: 'INVALID_INVITATION' } as const
  }

  const tokenHash = createHash('sha256')
    .update(token, 'utf8')
    .digest('hex')

  return prisma.$transaction(async tx => {
    const candidate = await tx.workspaceInvitation.findUnique({
      where: { tokenHash },
      select: { workspaceId: true }
    })

    if (!candidate) {
      return { status: 'INVALID_INVITATION' } as const
    }

    const workspaceId = candidate.workspaceId

    // Share the same lock used by membership and invitation mutations.
    const locked = await tx.$queryRaw<
      { id: string; slug: string }[]
    >`
      SELECT id, slug FROM "Workspace"
      WHERE id = ${workspaceId}
      FOR UPDATE
    `

    if (
      locked.length !== 1 ||
      locked[0].slug.startsWith('personal-')
    ) {
      return { status: 'INVALID_INVITATION' } as const
    }

    // Recheck account identity and verification inside the transaction.
    const users = await tx.$queryRaw<{
      id: string
      email: string
      emailVerifiedAt: Date | null
      tokenVersion: number
    }[]>`
      SELECT id, email, "emailVerifiedAt", "tokenVersion"
      FROM "User"
      WHERE id = ${userId}
      FOR UPDATE
    `

    const user = users[0]

    if (!user || user.tokenVersion !== tokenVersion) {
      return { status: 'UNAUTHENTICATED' } as const
    }

    if (!user.emailVerifiedAt) {
      return { status: 'EMAIL_NOT_VERIFIED' } as const
    }

    const invitation = await tx.workspaceInvitation.findUnique({
      where: { tokenHash }
    })

    if (
      !invitation ||
      invitation.workspaceId !== workspaceId ||
      invitation.email !== user.email.trim().toLowerCase()
    ) {
      return { status: 'INVALID_INVITATION' } as const
    }

    if (invitation.status !== 'PENDING') {
      return { status: 'INVALID_INVITATION' } as const
    }

    const now = new Date()

    if (invitation.expiresAt <= now) {
      await tx.workspaceInvitation.update({
        where: { id: invitation.id },
        data: { status: 'EXPIRED' }
      })

      return { status: 'EXPIRED_INVITATION' } as const
    }

    const inviter = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: invitation.invitedById
        }
      },
      select: { role: true }
    })

    if (
      !inviter ||
      !hasPermission(inviter.role, PERMISSIONS.MEMBERS_INVITE)
    ) {
      await tx.workspaceInvitation.update({
        where: { id: invitation.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: now
        }
      })

      return { status: 'INVALID_INVITATION' } as const
    }

    const existing = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      }
    })

    if (existing) {
      return { status: 'ALREADY_MEMBER' } as const
    }

    if (
      invitation.role !== 'SUB_ADMIN' &&
      invitation.role !== 'USER'
    ) {
      return { status: 'INVALID_INVITATION' } as const
    }

    const member = await tx.workspaceMember.create({
      data: {
        workspaceId,
        userId,
        role: invitation.role
      },
      select: {
        id: true,
        workspaceId: true,
        userId: true,
        role: true,
        createdAt: true
      }
    })

    await tx.workspaceInvitation.update({
      where: { id: invitation.id },
      data: {
        status: 'ACCEPTED',
        acceptedById: userId,
        acceptedAt: now
      }
    })

    await recordAudit(tx, userId, workspaceId, invitation.id, {
      entity: 'WorkspaceInvitation', action: 'ACCEPTED', metadata: { role: member.role }
    })
    return {
      status: 'ACCEPTED',
      data: member
    } as const

  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000
  })
}
