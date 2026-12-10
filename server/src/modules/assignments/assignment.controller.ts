import type { Request, Response } from 'express'

import {
  AssignmentError,
  getAssignments,
  replaceAssignments
} from './assignment.service'

import {
  assignmentIdSchema,
  replaceAssignmentsSchema
} from './assignment.validation'

import type {
  AssignmentResource
} from './assignment.validation'

function handleError(error: unknown, res: Response) {
  if (error instanceof AssignmentError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message
    })
  }

  console.error('Assignment module error:', error)

  return res.status(500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message: 'Internal server error'
  })
}

function validateContext(res: Response) {
  return (
    assignmentIdSchema.safeParse(
      res.locals.userId
    ).success &&
    assignmentIdSchema.safeParse(
      res.locals.workspaceId
    ).success
  )
}

export function listResourceAssignments(
  resource: AssignmentResource
) {
  return async (req: Request, res: Response) => {
    if (!validateContext(res)) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Authentication required'
      })
    }

    const id = assignmentIdSchema.safeParse(
      req.params.id
    )

    if (!id.success) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_RESOURCE',
        message: 'Invalid resource ID'
      })
    }

    try {
      const assignments = await getAssignments(
        res.locals.userId,
        res.locals.workspaceId,
        resource,
        id.data
      )

      return res.status(200).json({
        success: true,
        data: assignments
      })
    } catch (error) {
      return handleError(error, res)
    }
  }
}

export function updateResourceAssignments(
  resource: AssignmentResource
) {
  return async (req: Request, res: Response) => {
    if (!validateContext(res)) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Authentication required'
      })
    }

    const id = assignmentIdSchema.safeParse(
      req.params.id
    )

    const parsed = replaceAssignmentsSchema.safeParse(
      req.body
    )

    if (!id.success || !parsed.success) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_ASSIGNMENTS',
        message: 'Invalid assignment request'
      })
    }

    try {
      const assignments = await replaceAssignments(
        res.locals.userId,
        res.locals.workspaceId,
        resource,
        id.data,
        parsed.data
      )

      return res.status(200).json({
        success: true,
        code: 'ASSIGNMENTS_UPDATED',
        message: 'Assignments updated successfully',
        data: assignments
      })
    } catch (error) {
      return handleError(error, res)
    }
  }
}
