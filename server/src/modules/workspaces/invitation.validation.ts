import { z } from 'zod'

export const invitationIdSchema =
  z.string().uuid()

export const createInvitationSchema = z.object({
  email: z.string()
    .trim()
    .toLowerCase()
    .max(254)
    .email(),

  role: z.enum(['SUB_ADMIN', 'USER'])
}).strict()

export const acceptInvitationSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/)
}).strict()

export type CreateInvitationInput =
  z.infer<typeof createInvitationSchema>

export type AcceptInvitationInput =
  z.infer<typeof acceptInvitationSchema>
