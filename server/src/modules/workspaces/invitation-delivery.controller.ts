import type { Request, Response, NextFunction } from 'express'
import { createInvitationSchema } from './invitation.validation'
import { createAndDeliverInvitation } from './invitation-delivery.service'

export async function sendInvitation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  res.setHeader('Cache-Control', 'no-store')

  try {
    const parsed = createInvitationSchema.safeParse(req.body)

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PAYLOAD',
        message: 'Invalid invitation payload'
      })
    }

    const result = await createAndDeliverInvitation(
      res.locals.userId,
      res.locals.workspaceId,
      parsed.data
    )

    switch (result.status) {
      case 'SENT':
        return res.status(201).json({
          success: true,
          code: 'INVITATION_SENT',
          message: 'Invitation email accepted for delivery',
          data: result.data
        })

      case 'DELIVERY_UNAVAILABLE':
        return res.status(503).json({
          success: false,
          code: 'DELIVERY_UNAVAILABLE',
          message: 'Invitation email delivery is unavailable'
        })

      case 'DELIVERY_FAILED':
        return res.status(503).json({
          success: false,
          code: 'DELIVERY_FAILED',
          message: 'Invitation created but email delivery could not be confirmed. Cancel it before creating a replacement.',
          data: result.data
        })

      case 'FORBIDDEN':
        return res.status(403).json({
          success: false,
          code: result.status,
          message: 'Insufficient permissions'
        })

      case 'NOT_FOUND':
        return res.status(404).json({
          success: false,
          code: result.status,
          message: 'Workspace not found'
        })

      case 'PERSONAL_WORKSPACE':
      case 'ALREADY_MEMBER':
      case 'ALREADY_INVITED':
        return res.status(409).json({
          success: false,
          code: result.status,
          message: 'Invitation cannot be created'
        })

      default:
        throw new Error('Unexpected invitation delivery result')
    }
  } catch (error) {
    next(error)
  }
}
