import { prisma } from '../../config/prisma'

import {
  generateVerificationToken,
  hashVerificationToken,
  isValidVerificationToken,
  EMAIL_VERIFICATION_RESEND_MS,
} from './email-verification-token'

type LockedUser = {
  id: string
  email: string
  emailVerifiedAt: Date | null
}

export async function issueEmailVerification(userId: string) {
  return prisma.$transaction(async (tx) => {
    const users = await tx.$queryRaw<LockedUser[]>`
      SELECT "id", "email", "emailVerifiedAt"
      FROM "User"
      WHERE "id" = ${userId}
      FOR UPDATE
    `

    const user = users[0]

    if (!user) {
      return { status: 'NOT_FOUND' } as const
    }

    if (user.emailVerifiedAt) {
      return { status: 'ALREADY_VERIFIED' } as const
    }

    const existing = await tx.emailVerificationToken.findUnique({
      where: { userId },
    })

    const now = new Date()

    if (existing) {
      const remaining =
        existing.createdAt.getTime() +
        EMAIL_VERIFICATION_RESEND_MS -
        now.getTime()

      if (remaining > 0) {
        return {
          status: 'COOLDOWN',
          retryAfterSeconds: Math.ceil(remaining / 1000),
        } as const
      }
    }

    const generated = generateVerificationToken(now)

    const tokenData = {
      email: user.email,
      tokenHash: generated.tokenHash,
      createdAt: generated.createdAt,
      expiresAt: generated.expiresAt,
    }

    await tx.emailVerificationToken.upsert({
      where: { userId },
      create: {
        userId,
        ...tokenData,
      },
      update: tokenData,
    })

    return {
      status: 'ISSUED',
      email: user.email,
      token: generated.token,
      expiresAt: generated.expiresAt,
    } as const
  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000,
  })
}

export async function confirmEmailVerification(
  userId: string,
  token: unknown
) {
  if (!isValidVerificationToken(token)) {
    return { status: 'INVALID_TOKEN' } as const
  }

  const tokenHash = hashVerificationToken(token)

  return prisma.$transaction(async (tx) => {
    const users = await tx.$queryRaw<LockedUser[]>`
      SELECT "id", "email", "emailVerifiedAt"
      FROM "User"
      WHERE "id" = ${userId}
      FOR UPDATE
    `

    const user = users[0]

    if (!user) {
      return { status: 'NOT_FOUND' } as const
    }

    const existing = await tx.emailVerificationToken.findUnique({
      where: { userId },
    })

    if (
      !existing ||
      existing.tokenHash !== tokenHash ||
      existing.email !== user.email
    ) {
      return { status: 'INVALID_TOKEN' } as const
    }

    const now = new Date()

    if (existing.expiresAt.getTime() <= now.getTime()) {
      return { status: 'EXPIRED_TOKEN' } as const
    }

    if (user.emailVerifiedAt) {
      return { status: 'ALREADY_VERIFIED' } as const
    }

    await tx.user.update({
      where: { id: userId },
      data: {
        emailVerifiedAt: now,
      },
    })

    await tx.emailVerificationToken.delete({
      where: { userId },
    })

    return {
      status: 'VERIFIED',
      emailVerifiedAt: now,
    } as const
  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000,
  })
}
