import { workspaceRequest } from './client'

export type MemberRole = 'ADMIN' | 'SUB_ADMIN' | 'USER'
export type InvitationRole = 'SUB_ADMIN' | 'USER'

export type InvitationStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'CANCELLED'
  | 'EXPIRED'

export interface TeamMember {
  id: string
  userId: string
  role: MemberRole
  createdAt: string
  updatedAt: string
  user: {
    id: string
    name: string
    email: string
  }
}

export interface TeamInvitation {
  id: string
  workspaceId: string
  email: string
  role: InvitationRole
  status: InvitationStatus
  invitedById: string
  acceptedById: string | null
  expiresAt: string
  acceptedAt: string | null
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Paginated<T> {
  items: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

type ApiResponse<T> = {
  success: boolean
  message?: string
  code?: string
  data: T
}

function workspacePath(workspaceId: string) {
  return `/workspaces/${encodeURIComponent(workspaceId)}`
}

export const teamApi = {
  listMembers(
    token: string,
    workspaceId: string,
    page = 1,
    limit = 20
  ) {
    return workspaceRequest<ApiResponse<Paginated<TeamMember>>>(
      workspaceId,
      `${workspacePath(workspaceId)}/members?page=${page}&limit=${limit}`,
      {},
      token
    )
  },

  listInvitations(
    token: string,
    workspaceId: string,
    page = 1,
    limit = 20
  ) {
    return workspaceRequest<ApiResponse<Paginated<TeamInvitation>>>(
      workspaceId,
      `${workspacePath(workspaceId)}/invitations?page=${page}&limit=${limit}`,
      {},
      token
    )
  },

  sendInvitation(
    token: string,
    workspaceId: string,
    email: string,
    role: InvitationRole
  ) {
    return workspaceRequest<ApiResponse<unknown>>(
      workspaceId,
      `${workspacePath(workspaceId)}/invitations/email`,
      {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          role
        })
      },
      token
    )
  },

  cancelInvitation(
    token: string,
    workspaceId: string,
    invitationId: string
  ) {
    return workspaceRequest<ApiResponse<TeamInvitation>>(
      workspaceId,
      `${workspacePath(workspaceId)}/invitations/${encodeURIComponent(invitationId)}`,
      { method: 'DELETE' },
      token
    )
  },

  updateMemberRole(
    token: string,
    workspaceId: string,
    memberId: string,
    role: MemberRole
  ) {
    return workspaceRequest<ApiResponse<unknown>>(
      workspaceId,
      `${workspacePath(workspaceId)}/members/${encodeURIComponent(memberId)}/role`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role })
      },
      token
    )
  },

  removeMember(
    token: string,
    workspaceId: string,
    memberId: string
  ) {
    return workspaceRequest<{
      success: boolean
      message: string
    }>(
      workspaceId,
      `${workspacePath(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' },
      token
    )
  }
}
