import { z } from 'zod'
import {
  isValidVerificationToken,
} from './email-verification-token'

export const verificationRequestSchema =
  z.object({}).strict()

export const verificationConfirmSchema =
  z.object({
    token: z.string()
      .length(64)
      .refine(
        value => isValidVerificationToken(value),
        'Invalid verification token'
      ),
  }).strict()
