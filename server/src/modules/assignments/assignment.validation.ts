import { z } from 'zod'

export const assignmentResourceSchema = z.enum([
  'project',
  'task'
])

export const assignmentIdSchema = z.string().uuid()

export const replaceAssignmentsSchema = z.object({
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
  memberIds: z.array(z.string().uuid())
    .max(100, 'Maximum 100 employees per request')
    .refine(
      ids => new Set(ids).size === ids.length,
      'Duplicate employee IDs are not allowed'
    )
}).strict()

export type AssignmentResource = z.infer<
  typeof assignmentResourceSchema
>

export type ReplaceAssignmentsInput = z.infer<
  typeof replaceAssignmentsSchema
>