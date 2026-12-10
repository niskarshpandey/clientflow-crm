import { useContext } from 'react'
import { WorkspaceContext } from '../context/WorkspaceContext'

export function useWorkspace() {
  const context = useContext(WorkspaceContext)

  if (!context) {
    throw new Error(
      'useWorkspace must be used within WorkspaceProvider'
    )
  }

  return context
}

export function useContactAccess() {
  const { activeWorkspace, isLoading, isSwitching } = useWorkspace()
  const role = !isLoading && !isSwitching ? activeWorkspace?.role : undefined
  return {
    canManage: role === 'ADMIN' || role === 'SUB_ADMIN',
    canDelete: role === 'ADMIN'
  }
}

export function useWorkspaceId(): string {
  const {
    activeWorkspace,
    isLoading,
    isSwitching,
  } = useWorkspace()

  if (!activeWorkspace || isLoading || isSwitching) {
    throw new Error(
      'CRM components require a verified active workspace'
    )
  }

  return activeWorkspace.id
}
