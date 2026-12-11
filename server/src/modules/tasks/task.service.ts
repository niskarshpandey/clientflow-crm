import { auditFields, recordAudit } from '../audit/audit.service'

import {
  CrmAccessError,
  resolveCrmAccess,
  projectReadScope,
  taskReadScope,
  projectUpdateScope,
  taskUpdateScope,
  requireCrmCreate,
  requireCrmDelete,
  isTaskStatusOnlyUpdate
} from '../rbac/crm-access'

async function resolveAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string
) {
  try {
    return await resolveCrmAccess(tx, userId, workspaceId)
  } catch (error) {
    if (error instanceof CrmAccessError) {
      throw new TaskError(403, error.message)
    }
    throw error
  }
}

function enforceAccess<T>(action: () => T): T {
  try {
    return action()
  } catch (error) {
    if (error instanceof CrmAccessError) {
      throw new TaskError(403, error.message)
    }
    throw error
  }
}

async function lockCrmWorkspace(
  tx: Prisma.TransactionClient,
  workspaceId: string
) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Workspace"
    WHERE id = ${workspaceId}
    FOR UPDATE
  `

  if (rows.length !== 1) {
    throw new TaskError(404, 'Workspace not found')
  }
}

﻿import { prisma } from '../../config/prisma'
import { Prisma } from '../../generated/prisma/client'

import type {
  CreateTaskInput,
  UpdateTaskInput,
  TaskQuery
} from './task.validation'

export class TaskError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message)
    this.name = 'TaskError'
  }
}

const taskInclude = {
  project: {
    select: {
      id: true,
      name: true,
      status: true,
      client: {
        select: {
          id: true,
          name: true,
          company: true
        }
      }
    }
  }
} satisfies Prisma.TaskInclude

function handleDatabaseError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      throw new TaskError(404, 'Task not found')
    }

    if (error.code === 'P2003') {
      throw new TaskError(409, 'Related record is unavailable or still in use')
    }

    if (error.code === 'P2034') {
      throw new TaskError(409, 'Concurrent update detected. Please try again')
    }
  }

  throw error
}

function validateDates(
  startDate: Date | null,
  dueDate: Date | null
) {
  if (startDate && dueDate && dueDate < startDate) {
    throw new TaskError(
      400,
      'Due date cannot be earlier than start date'
    )
  }
}

export async function createTask(
  ownerId: string,
  workspaceId: string,
  data: CreateTaskInput
) {
  try {
    return await prisma.$transaction(async tx => {
      await lockCrmWorkspace(tx, workspaceId)
      const access = await resolveAccess(tx, ownerId, workspaceId)
      enforceAccess(() => requireCrmCreate(access))

      const parentProject = await tx.project.findFirst({
        where: {
          id: data.projectId,
          ...enforceAccess(() => projectReadScope(access))
        },
        select: { id: true }
      })

      if (!parentProject) {
        throw new TaskError(404, 'Project not found')
      }


      const startDate = data.startDate
        ? new Date(data.startDate)
        : null

      const dueDate = data.dueDate
        ? new Date(data.dueDate)
        : null

      validateDates(startDate, dueDate)

      const created = await tx.task.create({
        data: {
          ...data,
          ownerId, workspaceId,
          startDate,
          dueDate,
          completedAt: data.status === 'COMPLETED'
            ? new Date()
            : null
        },
        include: taskInclude
      })

      if (access.role === 'SUB_ADMIN') {
        await tx.taskAssignment.create({
          data: {
            workspaceId,
            taskId: created.id,
            memberId: access.memberId
          }
        })
      }

      await recordAudit(tx, ownerId, workspaceId, created.id, { entity: 'Task', action: 'CREATED', metadata: { status: created.status } })
      return created
    }, {
      isolationLevel: 'ReadCommitted'
    })
  } catch (error) {
    handleDatabaseError(error)
  }
}

export async function getTasks(
  ownerId: string,
  workspaceId: string,
  query: TaskQuery
) {
    return prisma.$transaction(async tx => {
      const access = await resolveAccess(tx, ownerId, workspaceId)


  const {
    search,
    status,
    priority,
    projectId,
    page,
    limit
  } = query

  const where: Prisma.TaskWhereInput =
        enforceAccess(() => taskReadScope(access))

  if (status) where.status = status

  if (priority) where.priority = priority

  if (projectId) where.projectId = projectId

  if (search) {
    where.AND = [{ OR: [
      {
        title: {
          contains: search,
          mode: 'insensitive'
        }
      },
      {
        description: {
          contains: search,
          mode: 'insensitive'
        }
      },
      {
        project: {
          name: {
            contains: search,
            mode: 'insensitive'
          }
        }
      }
    ] }]
  }

  const [tasks, total] = await Promise.all([
    tx.task.findMany({
      where,
      include: taskInclude,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' }
      ]
    }),
    tx.task.count({ where })
  ])

  return {
    tasks,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit)
    }
  }

    }, {
      isolationLevel: 'RepeatableRead'
    })
  }



export async function getTaskById(
  ownerId: string,
  workspaceId: string,
  id: string
) {
    return prisma.$transaction(async tx => {
      const access = await resolveAccess(tx, ownerId, workspaceId)

      const record = await tx.task.findFirst({
        where: {
          id,
          ...enforceAccess(() => taskReadScope(access))
        },
        include: taskInclude
      })

      if (!record) {
        throw new TaskError(404, 'Task not found')
      }

      return record
    }, {
      isolationLevel: 'RepeatableRead'
    })
  }


export async function updateTask(
  ownerId: string,
  workspaceId: string,
  id: string,
  data: UpdateTaskInput
) {
  try {
    return await prisma.$transaction(async tx => {
      await lockCrmWorkspace(tx, workspaceId)
      const access = await resolveAccess(tx, ownerId, workspaceId)
      const scope = enforceAccess(() => taskUpdateScope(access, isTaskStatusOnlyUpdate(data)))
      const existing = await tx.task.findFirst({
        where: { id, AND: [scope] }
      })

      if (!existing) {
        throw new TaskError(404, 'Task not found')
      }

      if (data.projectId !== undefined) {

      const parentProject = await tx.project.findFirst({
        where: {
          id: data.projectId,
          ...enforceAccess(() => projectReadScope(access))
        },
        select: { id: true }
      })

      if (!parentProject) {
        throw new TaskError(404, 'Project not found')
      }

      }

      const startDate = data.startDate === undefined
        ? existing.startDate
        : data.startDate
          ? new Date(data.startDate)
          : null

      const dueDate = data.dueDate === undefined
        ? existing.dueDate
        : data.dueDate
          ? new Date(data.dueDate)
          : null

      validateDates(startDate, dueDate)

      const nextStatus = data.status ?? existing.status

      const completedAt = nextStatus === 'COMPLETED'
        ? existing.completedAt ?? new Date()
        : null

      const updated = await tx.task.update({
        where: { id, AND: [scope] },
        data: {
          ...data,
          startDate,
          dueDate,
          completedAt
        },
        include: taskInclude
      })
      if (existing.dueDate?.getTime() !== updated.dueDate?.getTime() ||
          updated.status === 'COMPLETED' || updated.status === 'CANCELLED') {
        await tx.notification.deleteMany({
          where: { workspaceId, taskId: updated.id, reminderDay: { not: null } }
        })
      }
      const fields = auditFields(data)
      await recordAudit(tx, ownerId, workspaceId, updated.id, existing.status !== updated.status
        ? { entity: 'Task', action: 'STATUS_CHANGED', metadata: { from: existing.status, to: updated.status, fields } }
        : { entity: 'Task', action: 'UPDATED', metadata: { fields } })
      return updated
    }, {
      isolationLevel: 'ReadCommitted'
    })
  } catch (error) {
    handleDatabaseError(error)
  }
}

export async function deleteTask(
  ownerId: string,
  workspaceId: string,
  id: string
) {
    try {
      await prisma.$transaction(async tx => {
        await lockCrmWorkspace(tx, workspaceId)

        const access = await resolveAccess(tx, ownerId, workspaceId)

        enforceAccess(() => requireCrmDelete(access))

        const target = await tx.task.findFirst({ where: { id, workspaceId }, select: { id: true } })
        if (!target) throw new TaskError(404, 'Task not found')
        await recordAudit(tx, ownerId, workspaceId, target.id, { entity: 'Task', action: 'DELETED', metadata: {} })
        const result = await tx.task.deleteMany({
          where: { id, workspaceId }
        })

        if (result.count === 0) {
          throw new TaskError(404, 'Task not found')
        }
      }, {
        isolationLevel: 'ReadCommitted'
      })
    } catch (error) {
      handleDatabaseError(error)
    }
  }


export async function getProjectTaskSummary(
  ownerId: string,
  workspaceId: string,
  projectId: string
) {
  return prisma.$transaction(async tx => {
    const access = await resolveAccess(tx, ownerId, workspaceId)

      const project = await tx.project.findFirst({
        where: {
          id: projectId,
          ...enforceAccess(() => projectReadScope(access))
        },
        select: { id: true }
      })

      if (!project) {
        throw new TaskError(404, 'Project not found')
      }

    const groups = await tx.task.groupBy({
      by: ['status'],
      where: {
        ...enforceAccess(() => taskReadScope(access)),
        projectId
      },
      _count: {
        _all: true
      }
    })

    const counts = {
      TO_DO: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      COMPLETED: 0,
      CANCELLED: 0
    }

    for (const group of groups) {
      counts[group.status] = group._count._all
    }

    const total = Object.values(counts)
      .reduce((sum, count) => sum + count, 0)

    const activeScope = total - counts.CANCELLED

    const progress = activeScope === 0
      ? 0
      : Math.round(
          (counts.COMPLETED / activeScope) * 100
        )

    return {
      projectId,
      total,
      todo: counts.TO_DO,
      inProgress: counts.IN_PROGRESS,
      inReview: counts.IN_REVIEW,
      completed: counts.COMPLETED,
      cancelled: counts.CANCELLED,
      progress
    }
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead
  })
}
