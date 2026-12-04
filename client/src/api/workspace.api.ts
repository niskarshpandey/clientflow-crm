import { apiRequest } from './client'

export type WorkspaceRole =
  | 'ADMIN'
  | 'SUB_ADMIN'
  | 'USER'

export interface Workspace {
  id: string
  name: string
  slug: string
  role: WorkspaceRole
  createdAt: string
  updatedAt: string
  joinedAt?: string
}

export interface WorkspacePagination {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface WorkspaceListResponse {
  success: boolean
  data: {
    items: Workspace[]
    pagination: WorkspacePagination
  }
}

export interface WorkspaceResponse {
  success: boolean
  message?: string
  data: Workspace
}

export const workspaceApi = {
  list(token: string, page = 1, limit = 100) {
    return apiRequest<WorkspaceListResponse>(
      `/workspaces?page=${page}&limit=${limit}`,
      {},
      token
    )
  },

  create(token: string, name: string) {
    return apiRequest<WorkspaceResponse>(
      '/workspaces',
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      },
      token
    )
  },

  rename(token: string, workspaceId: string, name: string) {
    return apiRequest<WorkspaceResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      },
      token
    )
  },

  getById(token: string, workspaceId: string) {
    return apiRequest<WorkspaceResponse>(
      `/workspaces/${encodeURIComponent(workspaceId)}`,
      {},
      token
    )
  },

  getActive(token: string, workspaceId: string) {
    return apiRequest<WorkspaceResponse>(
      '/workspaces/active',
      {
        headers: {
          'X-Workspace-Id': workspaceId,
        },
      },
      token
    )
  },
}
