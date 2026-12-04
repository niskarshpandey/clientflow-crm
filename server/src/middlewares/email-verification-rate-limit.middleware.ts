import { rateLimit } from 'express-rate-limit'
import type {
  Request,
  Response,
  NextFunction,
} from 'express'

function createVerificationLimiter(
  operation: 'request' | 'confirm',
  limit: number
) {
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,

    keyGenerator: (_req, res) =>
      `email-verification:${operation}:${res.locals.userId}`,

    handler: (_req, res) => {
      res.setHeader('Cache-Control', 'no-store')

      res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        message: 'Too many verification attempts. Please try again later.',
      })
    },
  })

  return (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    res.setHeader('Cache-Control', 'no-store')

    if (
      typeof res.locals.userId !== 'string' ||
      !res.locals.userId
    ) {
      res.status(401).json({
        success: false,
        message: 'Authentication required',
      })
      return
    }

    return limiter(req, res, next)
  }
}

export const verificationRequestLimiter =
  createVerificationLimiter('request', 5)

export const verificationConfirmLimiter =
  createVerificationLimiter('confirm', 20)
