import type {
  Request,
  Response,
  NextFunction
} from 'express'

import { z } from 'zod'

import {
  createInvitationSchema,
  invitationIdSchema
} from './invitation.validation'

import {
  manageInvitation
} from './invitation.service'

const querySchema = z.object({
  page: z.coerce.number()
    .int().min(1).max(100000).default(1),
  limit: z.coerce.number()
    .int().min(1).max(100).default(20)
}).strict()

type Result = Awaited<
  ReturnType<typeof manageInvitation>
>

function sendResult(res: Response, result: Result) {
  res.setHeader('Cache-Control', 'no-store')

  switch (result.status) {
    case 'CREATED':
      return res.status(201).json({
        success: true,
        message: 'Invitation created successfully',
        data: {
          ...result.data,
          token: result.token
        }
      })

    case 'LISTED':
      return res.status(200).json({
        success: true,
        data: result.data
      })

    case 'CANCELLED':
      return res.status(200).json({
        success: true,
        message: 'Invitation cancelled successfully',
        data: result.data
      })

    case 'FORBIDDEN':
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      })

    case 'NOT_FOUND':
      return res.status(404).json({
        success: false,
        message: 'Invitation or workspace not found'
      })

    case 'PERSONAL_WORKSPACE':
      return res.status(409).json({
        success: false,
        message: 'Personal workspaces do not support invitations'
      })

    case 'ALREADY_MEMBER':
      return res.status(409).json({
        success: false,
        message: 'User is already a workspace member'
      })

    case 'ALREADY_INVITED':
      return res.status(409).json({
        success: false,
        message: 'A pending invitation already exists'
      })

    case 'NOT_PENDING':
      return res.status(409).json({
        success: false,
        message: 'Invitation is no longer pending'
      })
  }
}

export async function createInvitation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const parsed = createInvitationSchema.safeParse(req.body)

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: 'Invalid invitation payload'
      })
    }

    const result = await manageInvitation(
      res.locals.userId,
      res.locals.workspaceId,
      {
        type: 'CREATE',
        input: parsed.data
      }
    )

    return sendResult(res, result)
  } catch (error) {
    next(error)
  }
}

export async function listInvitations(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const parsed = querySchema.safeParse(req.query)

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: 'Invalid pagination query'
      })
    }

    const result = await manageInvitation(
      res.locals.userId,
      res.locals.workspaceId,
      {
        type: 'LIST',
        ...parsed.data
      }
    )

    return sendResult(res, result)
  } catch (error) {
    next(error)
  }
}

export async function cancelInvitation(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const parsed = invitationIdSchema.safeParse(
      req.params.invitationId
    )

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: 'Invalid invitation ID'
      })
    }

    const result = await manageInvitation(
      res.locals.userId,
      res.locals.workspaceId,
      {
        type: 'CANCEL',
        invitationId: parsed.data
      }
    )

    return sendResult(res, result)
  } catch (error) {
    next(error)
  }
}
