import { randomBytes, createHash } from 'node:crypto'

export const EMAIL_VERIFICATION_TTL_MS =
  24 * 60 * 60 * 1000

export const EMAIL_VERIFICATION_RESEND_MS =
  60 * 1000

export function isValidVerificationToken(
  token: unknown
): token is string {
  return (
    typeof token === 'string' &&
    /^[0-9a-f]{64}$/.test(token)
  )
}

export function hashVerificationToken(
  token: string
): string {
  if (!isValidVerificationToken(token)) {
    throw new Error('Invalid verification token format')
  }

  return createHash('sha256')
    .update(token, 'utf8')
    .digest('hex')
}

export function generateVerificationToken(
  now = new Date()
) {
  const timestamp = now.getTime()

  if (!Number.isFinite(timestamp)) {
    throw new Error('Invalid verification timestamp')
  }

  const token = randomBytes(32).toString('hex')

  return {
    token,
    tokenHash: hashVerificationToken(token),
    createdAt: new Date(timestamp),
    expiresAt: new Date(
      timestamp + EMAIL_VERIFICATION_TTL_MS
    ),
  }
}
