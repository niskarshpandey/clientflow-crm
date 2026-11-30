import type {
  Request,
  Response,
  NextFunction
} from 'express'

import { workspaceIdSchema } from '../modules/workspaces/workspace.validation'
import { getWorkspace } from '../modules/workspaces/workspace.service'

type WorkspaceSource = 'params' | 'header'

function createWorkspaceMiddleware(
  source: WorkspaceSource
) {
  return async function (
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    const userId = res.locals.userId

    if (typeof userId !== 'string' || !userId) {
      res.status(401).json({
        success: false,
        message: 'Authentication required'
      })
      return
    }

    const workspaceId = source === 'params'
      ? req.params.id
      : req.get('X-Workspace-Id')

    if (source === 'header' && workspaceId === undefined) {
      res.status(400).json({
        success: false,
        message: 'Workspace selection required'
      })
      return
    }

    const parsed = workspaceIdSchema.safeParse(workspaceId)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid workspace ID'
      })
      return
    }

    try {
      const workspace = await getWorkspace(
        userId,
        parsed.data
      )

      if (!workspace) {
        res.status(404).json({
          success: false,
          message: 'Workspace not found'
        })
        return
      }

      res.locals.workspace = workspace
      res.locals.workspaceId = workspace.id
      res.locals.workspaceRole = workspace.role

      next()
    } catch (error) {
      next(error)
    }
  }
}

export const requireWorkspaceMembership =
  createWorkspaceMiddleware('params')

export const requireActiveWorkspace =
  createWorkspaceMiddleware('header')
