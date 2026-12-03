import type {
  Request,
  Response,
  NextFunction
} from 'express'

import {
  memberIdSchema,
  updateMemberRoleSchema
} from './membership.validation'

import { manageMember } from './membership.service'

type MemberResult =
  Awaited<ReturnType<typeof manageMember>>

function sendResult(
  res: Response,
  result: MemberResult
) {
  switch (result.status) {
    case 'FORBIDDEN':
      res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      })
      return

    case 'NOT_FOUND':
      res.status(404).json({
        success: false,
        message: 'Member not found'
      })
      return

    case 'LAST_ADMIN':
      res.status(409).json({
        success: false,
        message: 'Cannot remove or demote the last workspace admin'
      })
      return

    case 'PERSONAL_OWNER':
      res.status(409).json({
        success: false,
        message: 'Personal workspace owner must remain an admin'
      })
      return

    case 'UPDATED':
      res.json({
        success: true,
        message: 'Member role updated successfully',
        data: result.data
      })
      return

    case 'REMOVED':
      res.json({
        success: true,
        message: 'Member removed successfully'
      })
      return
  }
}

export async function updateRole(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const memberId = memberIdSchema.safeParse(
    req.params.memberId
  )

  const parsed = updateMemberRoleSchema.safeParse(
    req.body
  )

  if (!memberId.success || !parsed.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid member ID or role'
    })
    return
  }

  try {
    const result = await manageMember(
      res.locals.userId,
      res.locals.workspaceId,
      memberId.data,
      {
        type: 'UPDATE_ROLE',
        input: parsed.data
      }
    )

    sendResult(res, result)
  } catch (error) {
    next(error)
  }
}

export async function removeMember(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const memberId = memberIdSchema.safeParse(
    req.params.memberId
  )

  if (!memberId.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid member ID'
    })
    return
  }

  try {
    const result = await manageMember(
      res.locals.userId,
      res.locals.workspaceId,
      memberId.data,
      { type: 'REMOVE' }
    )

    sendResult(res, result)
  } catch (error) {
    next(error)
  }
}
