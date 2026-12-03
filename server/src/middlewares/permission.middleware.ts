import type { RequestHandler } from 'express'

import {
  hasPermission,
  type Permission
} from '../modules/rbac/permissions'

export function requirePermission(
  permission: Permission
): RequestHandler {
  return (_req, res, next) => {
    const userId = res.locals.userId
    const workspaceId = res.locals.workspaceId
    const role = res.locals.workspaceRole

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
        message: 'Workspace access required'
      })
      return
    }

    if (!hasPermission(role, permission)) {
      res.status(403).json({
        success: false,
        message: 'Insufficient permissions'
      })
      return
    }

    next()
  }
}
