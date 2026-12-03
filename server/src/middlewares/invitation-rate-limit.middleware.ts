import { rateLimit } from 'express-rate-limit'
import type { RequestHandler } from 'express'

const WINDOW_MS = 15 * 60 * 1000

export const requireInvitationRateLimitContext: RequestHandler =
  (_req, res, next) => {
    const userId = res.locals.userId
    const workspaceId = res.locals.workspaceId

    if (typeof userId !== 'string' || !userId) {
      res.status(401).json({
        success: false,
        message: 'Authentication required'
      })
      return
    }

    if (typeof workspaceId !== 'string' || !workspaceId) {
      res.status(403).json({
        success: false,
        message: 'Workspace context required'
      })
      return
    }

    next()
  }

export const invitationUserLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skipFailedRequests: false,
  keyGenerator: (_req, res) =>
    `invitation-user:${res.locals.userId}`,
  message: {
    success: false,
    message: 'Too many invitation requests. Try again later.'
  }
})

export const invitationWorkspaceLimiter = rateLimit({
  windowMs: WINDOW_MS,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skipFailedRequests: false,
  keyGenerator: (_req, res) =>
    `invitation-workspace:${res.locals.workspaceId}`,
  message: {
    success: false,
    message: 'Workspace invitation limit exceeded. Try again later.'
  }
})
