const STORAGE_KEY = 'clientflow_pending_invitation_v1'
const MAX_AGE = 30 * 60 * 1000

let pendingToken: string | null = null
let expiresAt = 0

function validToken(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[a-f0-9]{64}$/.test(value)
}

export function captureInvitationLink(): void {
  if (window.location.pathname !== '/accept-invitation') return
  if (!window.location.hash) return

  const params = new URLSearchParams(
    window.location.hash.slice(1)
  )

  const tokens = params.getAll('token')

  clearPendingInvitationToken()

  if (tokens.length === 1 && validToken(tokens[0])) {
    pendingToken = tokens[0]
    expiresAt = Date.now() + MAX_AGE

    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          token: pendingToken,
          expiresAt
        })
      )
    } catch {
      // Memory-only fallback.
    }
  }

  window.history.replaceState(
    window.history.state,
    '',
    '/accept-invitation'
  )
}

export function getPendingInvitationToken(): string | null {
  if (pendingToken && expiresAt > Date.now()) {
    return pendingToken
  }

  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)

    if (raw) {
      const saved = JSON.parse(raw)

      if (
        validToken(saved.token) &&
        Number.isFinite(saved.expiresAt) &&
        saved.expiresAt > Date.now() &&
        saved.expiresAt <= Date.now() + MAX_AGE
      ) {
        pendingToken = saved.token
        expiresAt = saved.expiresAt
        return pendingToken
      }
    }
  } catch {
    // Invalid or unavailable storage.
  }

  clearPendingInvitationToken()
  return null
}

export function clearPendingInvitationToken(): void {
  pendingToken = null
  expiresAt = 0

  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Memory has already been cleared.
  }
}
