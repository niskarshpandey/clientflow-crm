export const AUTH_SYNC_CHANNEL = 'clientflow-auth-sync-v1'

export function publishEmailVerified(userId: string): void {
  if (typeof BroadcastChannel === 'undefined') return

  let channel: BroadcastChannel | undefined

  try {
    channel = new BroadcastChannel(AUTH_SYNC_CHANNEL)

    channel.postMessage({
      type: 'EMAIL_VERIFIED',
      userId
    })
  } catch {
    // Visibility refresh remains available as a fallback.
  } finally {
    channel?.close()
  }
}
