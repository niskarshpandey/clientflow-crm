import { apiRequest } from './client'

export type VerificationRequestResponse = {
  success: true
  code: 'VERIFICATION_SENT' | 'ALREADY_VERIFIED'
  message: string
  data?: {
    expiresAt: string
  }
}

export type VerificationConfirmResponse = {
  success: true
  code: 'EMAIL_VERIFIED' | 'ALREADY_VERIFIED'
  message: string
  data?: {
    emailVerifiedAt: string
  }
}

export function isVerificationToken(
  value: unknown
): value is string {
  return typeof value === 'string' &&
    /^[a-f0-9]{64}$/.test(value)
}

export const emailVerificationApi = {
  request(authToken: string) {
    return apiRequest<VerificationRequestResponse>(
      '/auth/verification/request',
      {
        method: 'POST',
        body: JSON.stringify({}),
        cache: 'no-store',
      },
      authToken
    )
  },

  confirm(authToken: string, verificationToken: string) {
    if (!isVerificationToken(verificationToken)) {
      throw new Error('Invalid verification link')
    }

    return apiRequest<VerificationConfirmResponse>(
      '/auth/verification/confirm',
      {
        method: 'POST',
        body: JSON.stringify({
          token: verificationToken,
        }),
        cache: 'no-store',
      },
      authToken
    )
  },
}
