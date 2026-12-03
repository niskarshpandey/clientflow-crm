import { randomBytes, createHash } from 'node:crypto'

export const INVITATION_EXPIRY_MS =
  48 * 60 * 60 * 1000

export function hashInvitationToken(token: string): string {
  return createHash('sha256')
    .update(token, 'utf8')
    .digest('hex')
}

export function generateInvitationToken(
  now = new Date()
) {
  const token = randomBytes(32).toString('hex')

  return {
    token,
    tokenHash: hashInvitationToken(token),
    expiresAt: new Date(
      now.getTime() + INVITATION_EXPIRY_MS
    )
  }
}
