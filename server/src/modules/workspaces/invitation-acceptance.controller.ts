import type {
  Request,
  Response,
  NextFunction
} from 'express'

import {
  acceptInvitationSchema
} from './invitation.validation'

import {
  acceptInvitation
} from './invitation-acceptance.service'

export async function confirmInvitation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  res.setHeader('Cache-Control', 'no-store')

  const userId = res.locals.userId
  const tokenVersion = res.locals.tokenVersion

  if (
    typeof userId !== 'string' ||
    !userId ||
    !Number.isSafeInteger(tokenVersion) ||
    tokenVersion < 0
  ) {
    res.status(401).json({
      success: false,
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication required'
    })
    return
  }

  const parsed = acceptInvitationSchema.safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: 'INVALID_INVITATION',
      message: 'Invalid invitation'
    })
    return
  }

  try {
    const result = await acceptInvitation(
      userId,
      tokenVersion,
      parsed.data.token
    )

    switch (result.status) {
      case 'ACCEPTED':
        res.status(200).json({
          success: true,
          code: 'INVITATION_ACCEPTED',
          message: 'Workspace joined successfully',
          data: result.data
        })
        return

      case 'UNAUTHENTICATED':
        res.status(401).json({
          success: false,
          code: 'SESSION_EXPIRED',
          message: 'Please sign in again'
        })
        return

      case 'EMAIL_NOT_VERIFIED':
        res.status(403).json({
          success: false,
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Verify your email before joining a workspace'
        })
        return

      case 'EXPIRED_INVITATION':
        res.status(410).json({
          success: false,
          code: 'INVITATION_EXPIRED',
          message: 'This invitation has expired'
        })
        return

      case 'ALREADY_MEMBER':
        res.status(409).json({
          success: false,
          code: 'ALREADY_MEMBER',
          message: 'You are already a member of this workspace'
        })
        return

      case 'INVALID_INVITATION':
        res.status(400).json({
          success: false,
          code: 'INVALID_INVITATION',
          message: 'Invitation is invalid or no longer available'
        })
        return
    }
  } catch (error) {
    next(error)
  }
}
