import { workspaceRequest } from './client'

import type { ApiResponse } from '../types/auth'

import type {
  DashboardOverview
} from '../types/dashboard'

export const dashboardApi = {
  getOverview(workspaceId: string, token: string) {
    return workspaceRequest<ApiResponse<DashboardOverview>>(
      workspaceId,
      '/dashboard/overview',
      {},
      token
    )
  }
}
