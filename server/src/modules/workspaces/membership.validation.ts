import { z } from 'zod'

export const memberIdSchema = z.string().uuid()

export const updateMemberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'SUB_ADMIN', 'USER'])
}).strict()

export type UpdateMemberRoleInput =
  z.infer<typeof updateMemberRoleSchema>
