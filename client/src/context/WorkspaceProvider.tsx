import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { WorkspaceContext } from './WorkspaceContext'
import { workspaceApi } from '../api/workspace.api'
import type { Workspace } from '../api/workspace.api'
import { ApiError } from '../api/client'
import { useAuth } from '../hooks/useAuth'

interface WorkspaceState {
  workspaces: Workspace[]
  activeWorkspace: Workspace | null
  isLoading: boolean
  isSwitching: boolean
  error: string
}

function initialState(): WorkspaceState {
  return {
    workspaces: [],
    activeWorkspace: null,
    isLoading: true,
    isSwitching: false,
    error: '',
  }
}

function readSelection(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function saveSelection(key: string, id: string) {
  try {
    sessionStorage.setItem(key, id)
  } catch {
    // Workspace remains available for this session.
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Unable to load workspace. Please try again.'
}

export function WorkspaceProvider({
  children,
}: {
  children: ReactNode
}) {
  const { user, token, isLoading } = useAuth()

  if (isLoading || !user || !token) {
    return null
  }

  return (
    <WorkspaceSession
      key={`${user.id}:${token}`}
      userId={user.id}
      token={token}
    >
      {children}
    </WorkspaceSession>
  )
}

function WorkspaceSession({
  userId,
  token,
  children,
}: {
  userId: string
  token: string
  children: ReactNode
}) {
  const { logout } = useAuth()
  const storageKey = `clientflow_workspace_${userId}`

  const [state, setState] =
    useState<WorkspaceState>(initialState)

  const [revision, setRevision] = useState(0)

  const requestVersion = useRef(0)
  const switching = useRef(false)
  const mutating = useRef(false)
  const [isMutating, setIsMutating] = useState(false)

  function beginWorkspaceMutation() {
    if (
      mutating.current ||
      switching.current ||
      state.isLoading
    ) {
      return false
    }

    mutating.current = true
    setIsMutating(true)
    return true
  }

  function endWorkspaceMutation(refresh: boolean) {
    if (!mutating.current) return

    mutating.current = false
    setIsMutating(false)

    if (refresh) {
      refreshWorkspaces()
    }
  }

  useEffect(() => {
    const version = ++requestVersion.current

    async function initialize() {
      try {
        const items: Workspace[] = []
        const seen = new Set<string>()
        let page = 1

        while (true) {
          const response = await workspaceApi.list(
            token,
            page,
            100
          )

          if (version !== requestVersion.current) return

          for (const workspace of response.data.items) {
            if (!seen.has(workspace.id)) {
              seen.add(workspace.id)
              items.push(workspace)
            }
          }

          if (page >= response.data.pagination.totalPages) {
            break
          }

          page++
        }

        if (!items.length) {
          throw new Error('No authorized workspaces found.')
        }

        const savedId = readSelection(storageKey)

        const preferred =
          items.find(item => item.id === savedId) ??
          items.find(item => item.slug === `personal-${userId}`) ??
          items[0]

        const response = await workspaceApi.getActive(
          token,
          preferred.id
        )

        if (version !== requestVersion.current) return

        if (response.data.id !== preferred.id) {
          throw new Error('Invalid workspace response.')
        }

        saveSelection(storageKey, response.data.id)

        setState({
          workspaces: items.map(item =>
            item.id === response.data.id
              ? response.data
              : item
          ),
          activeWorkspace: response.data,
          isLoading: false,
          isSwitching: false,
          error: '',
        })

      } catch (error) {
        if (version !== requestVersion.current) return

        if (error instanceof ApiError && error.status === 401) {
          logout()
          return
        }

        setState({
          ...initialState(),
          isLoading: false,
          error: getErrorMessage(error),
        })
      }
    }

    void initialize()

    function invalidatePendingRequests() {
      requestVersion.current++
      switching.current = false
    }

    return invalidatePendingRequests
  }, [token, userId, storageKey, revision, logout])

  const activeId = state.activeWorkspace?.id
  useEffect(() => {
    if (!activeId) return
    let cancelled = false
    let pending = false
    async function checkMembership() {
      if (pending || document.hidden || switching.current || mutating.current) return
      const version = requestVersion.current
      pending = true
      try {
        const { data } = await workspaceApi.getActive(token, activeId!)
        if (cancelled || version !== requestVersion.current) return
        setState(current => current.activeWorkspace?.id === data.id &&
          (current.activeWorkspace.role !== data.role || current.activeWorkspace.name !== data.name)
          ? { ...current, activeWorkspace: data, workspaces: current.workspaces.map(
              item => item.id === data.id ? data : item
            ) }
          : current)
      } catch (error) {
        if (cancelled || version !== requestVersion.current) return
        if (error instanceof ApiError && error.status === 401) logout()
        if (error instanceof ApiError && [403, 404].includes(error.status)) refreshWorkspaces()
      } finally {
        pending = false
      }
    }
    window.addEventListener('focus', checkMembership)
    document.addEventListener('visibilitychange', checkMembership)
    const timer = window.setInterval(checkMembership, 30000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', checkMembership)
      document.removeEventListener('visibilitychange', checkMembership)
    }
  }, [activeId, token, logout])

  function refreshWorkspaces() {
    if (mutating.current) return
    requestVersion.current++
    switching.current = false
    setState(initialState())
    setRevision(value => value + 1)
  }

  async function switchWorkspace(workspaceId: string) {
    if (
      state.isLoading ||
      mutating.current ||
      switching.current ||
      workspaceId === state.activeWorkspace?.id
    ) {
      return
    }

    if (!state.workspaces.some(item => item.id === workspaceId)) {
      setState(current => ({
        ...current,
        error: 'Workspace is not available.',
      }))
      return
    }

    switching.current = true

    const version = ++requestVersion.current

    setState(current => ({
      ...current,
      isSwitching: true,
      error: '',
    }))

    try {
      const response = await workspaceApi.getActive(
        token,
        workspaceId
      )

      if (version !== requestVersion.current) return

      if (response.data.id !== workspaceId) {
        throw new Error('Invalid workspace response.')
      }

      saveSelection(storageKey, workspaceId)

      setState(current => ({
        ...current,
        workspaces: current.workspaces.map(item =>
          item.id === workspaceId
            ? response.data
            : item
        ),
        activeWorkspace: response.data,
        isSwitching: false,
        error: '',
      }))

    } catch (error) {
      if (version !== requestVersion.current) return

      if (error instanceof ApiError && error.status === 401) {
        logout()
        return
      }

      if (
        error instanceof ApiError &&
        (error.status === 403 || error.status === 404)
      ) {
        refreshWorkspaces()
        return
      }

      setState(current => ({
        ...current,
        isSwitching: false,
        error: getErrorMessage(error),
      }))

    } finally {
      if (version === requestVersion.current) {
        switching.current = false
      }
    }
  }

  return (
    <WorkspaceContext.Provider
      value={{
        ...state,
        isMutating,
        beginWorkspaceMutation,
        endWorkspaceMutation,
        switchWorkspace,
        refreshWorkspaces,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  )
}
