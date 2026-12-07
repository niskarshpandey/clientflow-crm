import {
  isVerificationToken,
} from '../api/email-verification.api'

let pendingToken: string | null = null

export function captureVerificationLink(): void {
  if (window.location.pathname !== '/verify-email') {
    return
  }

  if (!window.location.hash) {
    return
  }

  const params = new URLSearchParams(
    window.location.hash.slice(1)
  )

  const tokens = params.getAll('token')

  pendingToken =
    tokens.length === 1 && isVerificationToken(tokens[0])
      ? tokens[0]
      : null

  window.history.replaceState(
    window.history.state,
    '',
    '/verify-email'
  )
}

export function getPendingVerificationToken(): string | null {
  return pendingToken
}

export function clearPendingVerificationToken(): void {
  pendingToken = null
}
