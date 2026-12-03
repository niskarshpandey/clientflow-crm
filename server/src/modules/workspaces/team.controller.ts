import type {
  Request,
  Response,
  NextFunction
} from 'express'

import {
  renameWorkspaceSchema,
  memberQuerySchema
} from './team.validation'

import * as service from './team.service'

export async function rename(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const parsed = renameWorkspaceSchema.safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid workspace name',
      errors: parsed.error.issues
    })
    return
  }

  try {
    const workspace = await service.renameWorkspace(
      res.locals.userId,
      res.locals.workspaceId,
      parsed.data
    )

    if (!workspace) {
      res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      })
      return
    }

    res.json({
      success: true,
      message: 'Workspace renamed successfully',
      data: workspace
    })
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2034'
    ) {
      res.status(409).json({
        success: false,
        message: 'Concurrent update detected. Please retry.'
      })
      return
    }

    next(error)
  }
}

export async function listMembers(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const parsed = memberQuerySchema.safeParse(req.query)

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid pagination parameters',
      errors: parsed.error.issues
    })
    return
  }

  try {
    const result = await service.listMembers(
      res.locals.userId,
      res.locals.workspaceId,
      parsed.data
    )

    if (!result) {
      res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      })
      return
    }

    res.json({
      success: true,
      data: result
    })
  } catch (error) {
    next(error)
  }
}
