import { workspaceRequest } from './client'

import type { ApiResponse } from '../types/auth'

import type {
  Client,
  ClientInput,
  ClientFilters,
  ClientListResponse
} from '../types/client'

export const clientsApi = {
  list(workspaceId: string, token: string, filters: ClientFilters = {}) {
    const params = new URLSearchParams()

    if (filters.search?.trim()) {
      params.set('search', filters.search.trim())
    }

    if (filters.status) {
      params.set('status', filters.status)
    }

    params.set('page', String(filters.page ?? 1))
    params.set('limit', String(filters.limit ?? 10))

    return workspaceRequest<ClientListResponse>(
      workspaceId,
      `/clients?${params.toString()}`,
      {},
      token
    )
  },

  get(workspaceId: string, token: string, id: string) {
    return workspaceRequest<ApiResponse<Client>>(
      workspaceId,
      `/clients/${encodeURIComponent(id)}`,
      {},
      token
    )
  },

  create(workspaceId: string, token: string, data: ClientInput) {
    return workspaceRequest<ApiResponse<Client>>(
      workspaceId,
      '/clients',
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
    data: Partial<ClientInput>
  ) {
    return workspaceRequest<ApiResponse<Client>>(
      workspaceId,
      `/clients/${encodeURIComponent(id)}`,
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
      `/clients/${encodeURIComponent(id)}`,
      {
        method: 'DELETE'
      },
      token
    )
  },

  convertLead(workspaceId: string, token: string, leadId: string) {
    return workspaceRequest<ApiResponse<Client>>(
      workspaceId,
      '/clients/convert-lead',
      {
        method: 'POST',
        body: JSON.stringify({ leadId })
      },
      token
    )
  }
}
