import { workspaceRequest } from './client'
import type {
  AssignmentResource,
  AssignmentResponse,
  ReplaceAssignmentsInput
} from '../types/assignment'

function assignmentEndpoint(
  resource: AssignmentResource,
  resourceId: string
): string {
  const collection = resource === 'project'
    ? 'projects'
    : 'tasks'

  return `/${collection}/${encodeURIComponent(resourceId)}/assignments`
}

export async function getResourceAssignments(
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string,
  token: string
) {
  const response = await workspaceRequest<AssignmentResponse>(
    workspaceId,
    assignmentEndpoint(resource, resourceId),
    { method: 'GET' },
    token
  )

  return response.data
}

export async function replaceResourceAssignments(
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string,
  input: ReplaceAssignmentsInput,
  token: string
) {
  const response = await workspaceRequest<AssignmentResponse>(
    workspaceId,
    assignmentEndpoint(resource, resourceId),
    {
      method: 'PUT',
      body: JSON.stringify(input)
    },
    token
  )

  return response.data
}