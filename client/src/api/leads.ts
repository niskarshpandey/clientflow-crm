import { workspaceRequest } from './client'

import type { ApiResponse } from '../types/auth'

import type {
  Lead,
  LeadInput,
  LeadFilters,
  LeadListResponse
} from '../types/lead'

export const leadsApi = {
  list(workspaceId: string, token: string, filters: LeadFilters = {}) {
    const params = new URLSearchParams()

    if (filters.search) {
      params.set('search', filters.search)
    }

    if (filters.status) {
      params.set('status', filters.status)
    }

    if (filters.priority) {
      params.set('priority', filters.priority)
    }

    params.set('page', String(filters.page ?? 1))
    params.set('limit', String(filters.limit ?? 10))

    return workspaceRequest<LeadListResponse>(
      workspaceId,
      `/leads?${params.toString()}`,
      {},
      token
    )
  },

  get(workspaceId: string, token: string, id: string) {
    return workspaceRequest<ApiResponse<Lead>>(
      workspaceId,
      `/leads/${encodeURIComponent(id)}`,
      {},
      token
    )
  },

  create(workspaceId: string, token: string, data: LeadInput) {
    return workspaceRequest<ApiResponse<Lead>>(
      workspaceId,
      '/leads',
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
    data: Partial<LeadInput>
  ) {
    return workspaceRequest<ApiResponse<Lead>>(
      workspaceId,
      `/leads/${encodeURIComponent(id)}`,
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
      `/leads/${encodeURIComponent(id)}`,
      {
        method: 'DELETE'
      },
      token
    )
  }
}
