import { z } from 'zod'

export const workspaceIdSchema = z.string().uuid()

export const createWorkspaceSchema = z.object({
  name: z.string()
    .trim()
    .min(2, 'Workspace name must contain at least 2 characters')
    .max(100, 'Workspace name cannot exceed 100 characters')
    .regex(/\p{L}/u, 'Workspace name must contain a letter')
    .refine(
      value => !/[\p{Cc}\p{Cf}]/u.test(value),
      'Workspace name contains invalid characters'
    )
}).strict()

export const workspaceQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
}).strict()

export type CreateWorkspaceInput =
  z.infer<typeof createWorkspaceSchema>

export type WorkspaceQueryInput =
  z.infer<typeof workspaceQuerySchema>
