import { apiRequest } from './client'

export type InvitationRole = 'USER' | 'SUB_ADMIN'

export interface InvitationAcceptanceResponse {
  success: true
  code: 'INVITATION_ACCEPTED'
  message: string
  data: {
    workspaceId: string
    userId: string
    role: InvitationRole
  }
}

export const invitationApi = {
  accept(authToken: string, invitationToken: string) {
    if (!/^[a-f0-9]{64}$/.test(invitationToken)) {
      throw new Error('Invalid invitation link')
    }

    return apiRequest<InvitationAcceptanceResponse>(
      '/workspaces/invitations/accept',
      {
        method: 'POST',
        body: JSON.stringify({
          token: invitationToken
        }),
        cache: 'no-store'
      },
      authToken
    )
  }
}
