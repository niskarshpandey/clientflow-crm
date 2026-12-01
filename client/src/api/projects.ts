import { workspaceRequest } from './client'

import type { ApiResponse } from '../types/auth'

import type {
  Project,
  ProjectInput,
  ProjectFilters,
  ProjectListResponse
} from '../types/project'

export const projectsApi = {
  list(
    workspaceId: string, token: string,
    filters: ProjectFilters = {}
  ) {
    const params = new URLSearchParams()

    if (filters.search?.trim()) {
      params.set('search', filters.search.trim())
    }

    if (filters.status) {
      params.set('status', filters.status)
    }

    if (filters.priority) {
      params.set('priority', filters.priority)
    }

    if (filters.clientId) {
      params.set('clientId', filters.clientId)
    }

    params.set('page', String(filters.page ?? 1))
    params.set('limit', String(filters.limit ?? 10))

    return workspaceRequest<ProjectListResponse>(
      workspaceId,
      `/projects?${params.toString()}`,
      {},
      token
    )
  },

  get(workspaceId: string, token: string, id: string) {
    return workspaceRequest<ApiResponse<Project>>(
      workspaceId,
      `/projects/${encodeURIComponent(id)}`,
      {},
      token
    )
  },

  create(workspaceId: string, token: string, data: ProjectInput) {
    return workspaceRequest<ApiResponse<Project>>(
      workspaceId,
      '/projects',
      {
        method: 'POST',
        body: JSON.stringify(data)
      },
      token
    )
  },

  update(
    workspaceId: string, token: string,
    id: string,
    data: Partial<ProjectInput>
  ) {
    return workspaceRequest<ApiResponse<Project>>(
      workspaceId,
      `/projects/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data)
      },
      token
    )
  },

  remove(workspaceId: string, token: string, id: string) {
    return workspaceRequest<{
      success: boolean
      message: string
    }>(
      workspaceId,
      `/projects/${encodeURIComponent(id)}`,
      {
        method: 'DELETE'
      },
      token
    )
  }
}
