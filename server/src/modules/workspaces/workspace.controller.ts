import type {
  Request,
  Response,
  NextFunction
} from 'express'

import {
  createWorkspaceSchema,
  workspaceQuerySchema
} from './workspace.validation'

import * as service from './workspace.service'

export async function list(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const parsed = workspaceQuerySchema.safeParse(req.query)

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid workspace query',
      errors: parsed.error.issues.map(issue => ({
        field: issue.path.join('.'),
        message: issue.message
      }))
    })
    return
  }

  try {
    const data = await service.listWorkspaces(
      res.locals.userId,
      parsed.data
    )

    res.json({
      success: true,
      data
    })
  } catch (error) {
    next(error)
  }
}

export async function create(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const parsed = createWorkspaceSchema.safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: 'Invalid workspace data',
      errors: parsed.error.issues.map(issue => ({
        field: issue.path.join('.'),
        message: issue.message
      }))
    })
    return
  }

  try {
    const workspace = await service.createWorkspace(
      res.locals.userId,
      parsed.data
    )

    res.status(201).json({
      success: true,
      message: 'Workspace created successfully',
      data: workspace
    })
  } catch (error) {
    next(error)
  }
}

export function getOne(
  _req: Request,
  res: Response
) {
  res.json({
    success: true,
    data: res.locals.workspace
  })
}
