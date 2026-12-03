import { z } from 'zod'

import {
  createWorkspaceSchema,
  workspaceQuerySchema
} from './workspace.validation'

export const renameWorkspaceSchema =
  createWorkspaceSchema

export const memberQuerySchema =
  workspaceQuerySchema

export type RenameWorkspaceInput =
  z.infer<typeof renameWorkspaceSchema>

export type MemberQueryInput =
  z.infer<typeof memberQuerySchema>
