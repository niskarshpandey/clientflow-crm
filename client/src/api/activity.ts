import { workspaceRequest } from './client'

export const entities = ['Lead','Client','Project','Task','Workspace','WorkspaceMember','WorkspaceInvitation'] as const
export const verbs = {
  CREATED: 'Created', UPDATED: 'Updated', DELETED: 'Deleted', STATUS_CHANGED: 'Changed status',
  CONVERTED: 'Converted to client', ASSIGNMENTS_CHANGED: 'Changed assignments', RENAMED: 'Renamed',
  INVITED: 'Invited', CANCELLED: 'Cancelled', ACCEPTED: 'Accepted', ROLE_CHANGED: 'Changed role', REMOVED: 'Removed'
} as const
export type Entity = typeof entities[number]
export type Action = keyof typeof verbs
export const labels: Record<Entity, string> = {
  Lead: 'Lead', Client: 'Client', Project: 'Project', Task: 'Task', Workspace: 'Workspace',
  WorkspaceMember: 'Employee', WorkspaceInvitation: 'Invitation'
}
export interface Activity {
  id: string
  entity: Entity
  entityId: string
  action: Action
  createdAt: string
  actor: { self: boolean; id?: string; role?: string }
  metadata: { fields?: string[]; status?: string; from?: string; to?: string; added?: number; removed?: number; role?: string }
}
export interface ActivityPage {
  items: Activity[]
  page: number
  limit: number
  total: number
  snapshot: string | null
}
export function readActivity(token: string, workspace: string, query: string, signal: AbortSignal) {
  return workspaceRequest<{data: ActivityPage}>(workspace, '/activity?' + query, { signal }, token)
}
