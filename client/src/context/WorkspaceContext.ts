import { createContext } from 'react'
import type { Workspace } from '../api/workspace.api'

export interface WorkspaceContextType {
  workspaces: Workspace[]
  activeWorkspace: Workspace | null
  isLoading: boolean
  isSwitching: boolean
  isMutating: boolean
  beginWorkspaceMutation: () => boolean
  endWorkspaceMutation: (refresh: boolean) => void
  error: string
  switchWorkspace: (workspaceId: string) => Promise<void>
  refreshWorkspaces: () => void
}

export const WorkspaceContext =
  createContext<WorkspaceContextType | undefined>(undefined)
