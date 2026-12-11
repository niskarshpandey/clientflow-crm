import { notifyAssignment } from '../notifications/service'
import { recordAudit } from '../audit/audit.service'
import { createHash } from 'node:crypto'
import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'

import {
  hasPermission,
  PERMISSIONS
} from '../rbac/permissions'

import {
  assignmentIdSchema,
  assignmentResourceSchema,
  replaceAssignmentsSchema
} from './assignment.validation'

import type {
  AssignmentResource,
  ReplaceAssignmentsInput
} from './assignment.validation'

export class AssignmentError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string
  ) {
    super(message)
    this.name = 'AssignmentError'
  }
}

async function lockWorkspace(
  tx: Prisma.TransactionClient,
  workspaceId: string
) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Workspace"
    WHERE id = ${workspaceId}
    FOR UPDATE
  `

  if (rows.length !== 1) {
    throw new AssignmentError(
      404, 'WORKSPACE_NOT_FOUND', 'Workspace not found'
    )
  }
}

async function requireAssignmentManager(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string
) {
  const actor = await tx.workspaceMember.findUnique({
    where: {
      workspaceId_userId: { workspaceId, userId }
    },
    select: { id: true, role: true }
  })

  if (!actor) {
    throw new AssignmentError(
      403, 'FORBIDDEN', 'Workspace membership required'
    )
  }

  if (hasPermission(
    actor.role,
    PERMISSIONS.ASSIGNMENTS_MANAGE_ALL
  )) {
    return { ...actor, scoped: false }
  }

  if (!hasPermission(
    actor.role,
    PERMISSIONS.ASSIGNMENTS_MANAGE_SCOPED
  )) {
    throw new AssignmentError(
      403, 'FORBIDDEN', 'You cannot manage assignments'
    )
  }

  const assigned = resource === 'project'
    ? await tx.projectAssignment.findFirst({
        where: {
          workspaceId,
          projectId: resourceId,
          memberId: actor.id
        },
        select: { id: true }
      })
    : await tx.taskAssignment.findFirst({
        where: {
          workspaceId,
          taskId: resourceId,
          memberId: actor.id
        },
        select: { id: true }
      })

  if (!assigned) {
    throw new AssignmentError(
      403, 'FORBIDDEN', 'Resource is outside your assignment scope'
    )
  }

  return { ...actor, scoped: true }
}

async function verifyResource(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string
) {
  const record = resource === 'project'
    ? await tx.project.findFirst({
        where: { id: resourceId, workspaceId },
        select: { assignmentVersion: { select: { version: true } } }
      })
    : await tx.task.findFirst({
        where: { id: resourceId, workspaceId },
        select: { assignmentVersion: { select: { version: true } } }
      })

  if (!record) {
    throw new AssignmentError(
      404, 'RESOURCE_NOT_FOUND', 'Project or task not found'
    )
  }
  return record.assignmentVersion?.version ?? 0
}

async function verifyMembers(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  memberIds: string[]
) {
  const members = await tx.workspaceMember.findMany({
    where: {
      workspaceId,
      id: { in: memberIds }
    },
    select: { id: true, role: true }
  })

  if (members.length !== memberIds.length) {
    throw new AssignmentError(
      400, 'INVALID_MEMBERS',
      'One or more employees are not workspace members'
    )
  }

  return members
}

const assignmentInclude = {
  member: {
    select: {
      id: true,
      role: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true
        }
      }
    }
  }
} as const

async function readAssignments(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string
) {
  if (resource === 'project') {
    return tx.projectAssignment.findMany({
      where: {
        workspaceId,
        projectId: resourceId
      },
      include: assignmentInclude,
      orderBy: [
        { createdAt: 'asc' },
        { id: 'asc' }
      ]
    })
  }

  return tx.taskAssignment.findMany({
    where: {
      workspaceId,
      taskId: resourceId
    },
    include: assignmentInclude,
    orderBy: [
      { createdAt: 'asc' },
      { id: 'asc' }
    ]
  })
}

function assignmentRevision(
  resourceId: string,
  version: number,
  rows: Awaited<ReturnType<typeof readAssignments>>
) {
  // Membership cascades and role changes can also change the editable set.
  const members = rows.map(row => [row.id, row.memberId, row.member.role])
  return createHash('sha256')
    .update(JSON.stringify([resourceId, version, members]))
    .digest('hex')
}

function validateResource(
  resource: AssignmentResource,
  resourceId: string
) {
  if (
    !assignmentResourceSchema.safeParse(resource).success ||
    !assignmentIdSchema.safeParse(resourceId).success
  ) {
    throw new AssignmentError(
      400, 'INVALID_RESOURCE', 'Invalid assignment resource'
    )
  }
}

export async function getAssignments(
  userId: string,
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string
) {
  validateResource(resource, resourceId)

  return prisma.$transaction(async tx => {
    await lockWorkspace(tx, workspaceId)

    await requireAssignmentManager(
      tx, userId, workspaceId, resource, resourceId
    )

    const version = await verifyResource(
      tx, workspaceId, resource, resourceId
    )

    const data = await readAssignments(tx, workspaceId, resource, resourceId)
    return { data, revision: assignmentRevision(resourceId, version, data) }
  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000
  })
}

export async function replaceAssignments(
  userId: string,
  workspaceId: string,
  resource: AssignmentResource,
  resourceId: string,
  input: ReplaceAssignmentsInput
) {
  validateResource(resource, resourceId)

  const parsed = replaceAssignmentsSchema.safeParse(input)

  if (!parsed.success) {
    throw new AssignmentError(
      400, 'INVALID_ASSIGNMENTS',
      'Invalid employee assignment data'
    )
  }

  return prisma.$transaction(async tx => {
    await lockWorkspace(tx, workspaceId)

    const actor = await requireAssignmentManager(
      tx, userId, workspaceId, resource, resourceId
    )

    const version = await verifyResource(
      tx, workspaceId, resource, resourceId
    )

    const existing = await readAssignments(tx, workspaceId, resource, resourceId)
    if (assignmentRevision(resourceId, version, existing) !== parsed.data.expectedRevision) {
      throw new AssignmentError(409, 'ASSIGNMENT_REVISION_CONFLICT',
        'Assignments changed. Refresh assignments and review your changes before saving.')
    }

    let memberIds = parsed.data.memberIds

    const requested = await verifyMembers(
      tx, workspaceId, memberIds
    )

    if (actor.scoped) {
      if (requested.some(member => member.role !== 'USER')) {
        throw new AssignmentError(
          403, 'FORBIDDEN',
          'Sub Admins can only assign regular employees'
        )
      }

      const protectedIds = existing
        .filter(row => row.member.role !== 'USER')
        .map(row => row.memberId)

      memberIds = [...new Set([
        ...protectedIds,
        ...memberIds
      ])]
    }

    if (resource === 'project') {
      await tx.projectAssignment.deleteMany({
        where: {
          workspaceId,
          projectId: resourceId,
          ...(memberIds.length
            ? { memberId: { notIn: memberIds } }
            : {})
        }
      })

      if (memberIds.length) {
        await tx.projectAssignment.createMany({
          data: memberIds.map(memberId => ({
            workspaceId,
            projectId: resourceId,
            memberId
          })),
          skipDuplicates: true
        })
      }
    } else {
      await tx.taskAssignment.deleteMany({
        where: {
          workspaceId,
          taskId: resourceId,
          ...(memberIds.length
            ? { memberId: { notIn: memberIds } }
            : {})
        }
      })

      if (memberIds.length) {
        await tx.taskAssignment.createMany({
          data: memberIds.map(memberId => ({
            workspaceId,
            taskId: resourceId,
            memberId
          })),
          skipDuplicates: true
        })
      }
    }

    const nextVersion = version + 1
    if (resource === 'project') {
      await tx.projectAssignmentVersion.upsert({
        where: { projectId: resourceId },
        create: { projectId: resourceId, version: nextVersion },
        update: { version: nextVersion }
      })
    } else {
      await tx.taskAssignmentVersion.upsert({
        where: { taskId: resourceId },
        create: { taskId: resourceId, version: nextVersion },
        update: { version: nextVersion }
      })
    }
    const data = await readAssignments(tx, workspaceId, resource, resourceId)
    const beforeIds = new Set(existing.map(row => row.memberId))
    const afterIds = new Set(data.map(row => row.memberId))
    const added = data.filter(row => !beforeIds.has(row.memberId)).length
    const removed = existing.filter(row => !afterIds.has(row.memberId)).length
    if (added) {
      await notifyAssignment(tx, workspaceId, userId, resource, resourceId, nextVersion,
        data.filter(row => !beforeIds.has(row.memberId)).map(row => row.memberId))
    }
    if (added || removed) {
      await recordAudit(tx, userId, workspaceId, resourceId, {
        entity: resource === 'project' ? 'Project' : 'Task',
        action: 'ASSIGNMENTS_CHANGED', metadata: { added, removed }
      })
    }
    return { data, revision: assignmentRevision(resourceId, nextVersion, data) }
  }, {
    isolationLevel: 'ReadCommitted',
    maxWait: 5000,
    timeout: 10000
  })
}