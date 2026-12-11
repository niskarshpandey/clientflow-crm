import { useEffect, useEffectEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from './useAuth'
import { useWorkspaceId } from './useWorkspace'
import { ApiError } from '../api/client'

// Resolve links through the resource API so access is checked again on open.
export function useRecordLink<T>(
  get: (workspace: string, token: string, id: string) => Promise<{ data: T }>,
  open: (record: T) => void,
  fail: (message: string) => void
) {
  const [params, setParams] = useSearchParams()
  const { token, logout } = useAuth()
  const workspace = useWorkspaceId()
  const show = useEffectEvent(open)
  const unavailable = useEffectEvent(fail)
  useEffect(() => {
    const id = params.get('view')
    if (!id || !token || params.get('workspace') !== workspace) return
    let current = true
    get(workspace, token, id).then(result => {
      if (current) show(result.data)
    }).catch(error => {
      if (!current) return
      if (error instanceof ApiError && error.status === 401) logout()
      else unavailable('This record is no longer available in this workspace.')
    }).finally(() => {
      if (current) setParams({}, { replace: true })
    })
    return () => { current = false }
  }, [get, params, setParams, token, workspace, logout])
}
