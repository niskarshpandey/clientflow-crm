export type AssignmentResource = 'project' | 'task'

export type AssignmentRole = 'ADMIN' | 'SUB_ADMIN' | 'USER'

export interface AssignmentMember {
  id: string
  role: AssignmentRole
  user: {
    id: string
    name: string
    email: string
  }
}

export interface ResourceAssignment {
  id: string
  workspaceId: string
  memberId: string
  projectId?: string
  taskId?: string
  createdAt: string
  member: AssignmentMember
}

export interface ReplaceAssignmentsInput {
  memberIds: string[]
}

export interface AssignmentResponse {
  success: boolean
  code?: string
  message?: string
  data: ResourceAssignment[]
}