import type {
  Request,
  Response,
  NextFunction
} from 'express'

import { rateLimit } from 'express-rate-limit'

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,

  keyGenerator: (_req, res) =>
    'invitation-acceptance:' + res.locals.userId,

  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')

    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: 'Too many invitation attempts. Please try again later.'
    })
  }
})

export function invitationAcceptanceLimiter(
  req: Request,
  res: Response,
  next: NextFunction
) {
  res.setHeader('Cache-Control', 'no-store')

  if (
    typeof res.locals.userId !== 'string' ||
    !res.locals.userId
  ) {
    res.status(401).json({
      success: false,
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication required'
    })
    return
  }

  return limiter(req, res, next)
}
