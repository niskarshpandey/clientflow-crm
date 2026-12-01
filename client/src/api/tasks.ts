import { workspaceRequest } from './client'

import type { ApiResponse } from '../types/auth'

import type {
  Task,
  TaskInput,
  TaskFilters,
  TaskListResponse,
  ProjectTaskSummary
} from '../types/task'

export const tasksApi = {
  list(
    workspaceId: string, token: string,
    filters: TaskFilters = {}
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

    if (filters.projectId) {
      params.set('projectId', filters.projectId)
    }

    params.set('page', String(filters.page ?? 1))

    params.set('limit', String(filters.limit ?? 10))

    return workspaceRequest<TaskListResponse>(
      workspaceId,
      `/tasks?${params.toString()}`,
      {},
      token
    )
  },

  get(
    workspaceId: string, token: string,
    id: string
  ) {
    return workspaceRequest<ApiResponse<Task>>(
      workspaceId,
      `/tasks/${encodeURIComponent(id)}`,
      {},
      token
    )
  },

  create(
    workspaceId: string, token: string,
    data: TaskInput
  ) {
    return workspaceRequest<ApiResponse<Task>>(
      workspaceId,
      '/tasks',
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
    data: Partial<TaskInput>
  ) {
    return workspaceRequest<ApiResponse<Task>>(
      workspaceId,
      `/tasks/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data)
      },
      token
    )
  },

  remove(
    workspaceId: string, token: string,
    id: string
  ) {
    return workspaceRequest<{
      success: boolean
      message: string
    }>(
      workspaceId,
      `/tasks/${encodeURIComponent(id)}`,
      {
        method: 'DELETE'
      },
      token
    )
  },

  getProjectSummary(
    workspaceId: string, token: string,
    projectId: string
  ) {
    return workspaceRequest<ApiResponse<ProjectTaskSummary>>(
      workspaceId,
      `/tasks/project/${encodeURIComponent(projectId)}/summary`,
      {},
      token
    )
  }
}
