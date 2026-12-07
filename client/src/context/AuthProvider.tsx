import { clearPendingVerificationToken } from '../utils/verification-link'
import { useCallback, useState, useEffect } from 'react'
import type { ReactNode } from 'react'
import { AuthContext } from './AuthContext'
import { authApi } from '../api/auth'
import { AUTH_SYNC_CHANNEL } from '../utils/auth-sync'

import type {
  User,
  LoginCredentials,
  RegisterCredentials
} from '../types/auth'

const TOKEN_KEY = 'clientflow_token'

export function AuthProvider({
  children
}: {
  children: ReactNode
}) {
  const [user, setUser] = useState<User | null>(null)

  const [token, setToken] = useState<string | null>(
    () => sessionStorage.getItem(TOKEN_KEY)
  )

  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true

    async function initializeAuth() {
      try {
        if (!token) {
          if (active) setUser(null)
          return
        }

        const response = await authApi.me(token)

        if (active) {
          setUser(response.data)
        }
      } catch {
        if (active) {
          sessionStorage.removeItem(TOKEN_KEY)
          setToken(null)
          setUser(null)
        }
      } finally {
        if (active) {
          setIsLoading(false)
        }
      }
    }

    void initializeAuth()

    return () => {
      active = false
    }
  }, [token])

  async function login(credentials: LoginCredentials) {
    const response = await authApi.login(credentials)

    sessionStorage.setItem(
      TOKEN_KEY,
      response.data.token
    )

    setUser(response.data.user)
    setToken(response.data.token)
  }

  async function register(credentials: RegisterCredentials) {
    await authApi.register(credentials)
  }

  function updateUser(updatedUser: User) {
    setUser(current =>
      current && current.id === updatedUser.id
        ? { ...current, ...updatedUser }
        : current
    )
  }

  const refreshUser = useCallback(async (): Promise<User> => {
    if (!token || sessionStorage.getItem(TOKEN_KEY) !== token) {
      throw new Error('Authentication required')
    }

    const response = await authApi.me(token)

    if (sessionStorage.getItem(TOKEN_KEY) !== token) {
      throw new Error('Authentication session changed')
    }

    setUser(current =>
      current && current.id === response.data.id
        ? { ...current, ...response.data }
        : current
    )

    return response.data
  }, [token])

  const userId = user?.id
  const emailVerifiedAt = user?.emailVerifiedAt

  useEffect(() => {
    if (!token || !userId || emailVerifiedAt) return

    let active = true
    let pending = false
    let queued = false
    let channel: BroadcastChannel | undefined

    async function synchronize() {
      if (!active || sessionStorage.getItem(TOKEN_KEY) !== token) {
        return
      }

      if (pending) {
        queued = true
        return
      }

      pending = true

      try {
        await refreshUser()
      } catch {
        // Preserve the current session on transient refresh failures.
      } finally {
        pending = false

        if (active && queued) {
          queued = false
          void synchronize()
        }
      }
    }

    function handleMessage(event: MessageEvent) {
      const data = event.data

      if (
        data &&
        data.type === 'EMAIL_VERIFIED' &&
        data.userId === userId
      ) {
        void synchronize()
      }
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        void synchronize()
      }
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(AUTH_SYNC_CHANNEL)
        channel.addEventListener('message', handleMessage)
      } catch {
        channel?.close()
        channel = undefined
      }
    }

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    )

    return () => {
      active = false
      channel?.removeEventListener('message', handleMessage)
      channel?.close()

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      )
    }
  }, [token, userId, emailVerifiedAt, refreshUser])

  const logout = useCallback(() => {
    clearPendingVerificationToken()
    sessionStorage.removeItem(TOKEN_KEY)
    setToken(null)
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(user && token),
        isLoading,
        login,
        register,
        updateUser,
        refreshUser,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
