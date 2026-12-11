import { auditFields, recordAudit } from '../audit/audit.service'
import { resolveContactScope } from '../rbac/contact-access'
import { canReadFinancial, canWriteFinancial, redactFinancial } from '../rbac/financial-access'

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
      throw new ProjectError(403, error.message)
    }
    throw error
  }
}

function enforceAccess<T>(action: () => T): T {
  try {
    return action()
  } catch (error) {
    if (error instanceof CrmAccessError) {
      throw new ProjectError(403, error.message)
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
    throw new ProjectError(404, 'Workspace not found')
  }
}

import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'

import type {
  CreateProjectInput,
  UpdateProjectInput,
  ProjectQueryInput
} from './project.validation'

export class ProjectError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message)
  }
}

const projectInclude = {
  client: {
    select: {
      id: true,
      name: true,
      company: true,
      status: true
    }
  }
} satisfies Prisma.ProjectInclude

function handleDatabaseError(error: unknown): never {
  if (error instanceof CrmAccessError) throw new ProjectError(403, error.message)
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error
  ) {
    if (error.code === 'P2025') {
      throw new ProjectError(404, 'Project not found')
    }

    if (error.code === 'P2003') {
      throw new ProjectError(
        409,
        'Related record is unavailable or still in use'
      )
    }

    if (error.code === 'P2034') {
      throw new ProjectError(
        409,
        'Concurrent update detected. Please retry.'
      )
    }
  }

  throw error
}

async function verifyClient(
  tx: Prisma.TransactionClient,
  ownerId: string,
  workspaceId: string,
  clientId: string
) {
  const scope = await resolveContactScope(tx, ownerId, workspaceId, 'read')
  const client = await tx.client.findFirst({
    where: {
      id: clientId,
      ...scope
    },
    select: {
      id: true
    }
  })

  if (!client) {
    throw new ProjectError(404, 'Client not found')
  }
}

function validateDates(
  startDate: Date | null,
  dueDate: Date | null
) {
  if (
    startDate &&
    dueDate &&
    dueDate.getTime() < startDate.getTime()
  ) {
    throw new ProjectError(
      400,
      'Due date cannot be earlier than start date'
    )
  }
}

export async function createProject(
  ownerId: string,
  workspaceId: string,
  data: CreateProjectInput
) {
  try {
    return await prisma.$transaction(async tx => {
      await lockCrmWorkspace(tx, workspaceId)
      const access = await resolveAccess(tx, ownerId, workspaceId)
      enforceAccess(() => requireCrmCreate(access))
      if (data.budget !== undefined && !canWriteFinancial(access.role)) throw new ProjectError(403, 'Financial write forbidden')
      await verifyClient(tx, ownerId, workspaceId, data.clientId)

      const startDate = data.startDate
        ? new Date(data.startDate)
        : null

      const dueDate = data.dueDate
        ? new Date(data.dueDate)
        : null

      validateDates(startDate, dueDate)

      const created = await tx.project.create({
        data: {
          ...data,
          ownerId, workspaceId,
          startDate,
          dueDate,
          completedAt: data.status === 'COMPLETED'
            ? new Date()
            : null
        },
        include: projectInclude
      })

      if (access.role === 'SUB_ADMIN') {
        await tx.projectAssignment.create({
          data: {
            workspaceId,
            projectId: created.id,
            memberId: access.memberId
          }
        })
      }

      await recordAudit(tx, ownerId, workspaceId, created.id, { entity: 'Project', action: 'CREATED', metadata: { status: created.status } })
      return redactFinancial(created, 'budget', canReadFinancial(access.role))
    }, {
      isolationLevel: 'ReadCommitted'
    })
  } catch (error) {
    handleDatabaseError(error)
  }
}

export async function getProjects(
  ownerId: string,
  workspaceId: string,
  query: ProjectQueryInput
) {
    return prisma.$transaction(async tx => {
      const access = await resolveAccess(tx, ownerId, workspaceId)


  const {
    search,
    status,
    priority,
    clientId,
    page,
    limit
  } = query

  const where: Prisma.ProjectWhereInput =
        enforceAccess(() => projectReadScope(access))

  if (status) where.status = status
  if (priority) where.priority = priority
  if (clientId) where.clientId = clientId

  if (search) {
    where.AND = [{ OR: [
      {
        name: {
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
        client: {
          name: {
            contains: search,
            mode: 'insensitive'
          }
        }
      },
      {
        client: {
          company: {
            contains: search,
            mode: 'insensitive'
          }
        }
      }
    ] }]
  }

  const [projects, total] = await Promise.all([
    tx.project.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' }
      ],
      include: projectInclude
    }),

    tx.project.count({ where })
  ])

  return {
    projects: projects.map(record => redactFinancial(record, 'budget', canReadFinancial(access.role))),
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



export async function getProjectById(
  ownerId: string,
  workspaceId: string,
  id: string
) {
    return prisma.$transaction(async tx => {
      const access = await resolveAccess(tx, ownerId, workspaceId)

      const record = await tx.project.findFirst({
        where: {
          id,
          ...enforceAccess(() => projectReadScope(access))
        },
        include: projectInclude
      })

      if (!record) {
        throw new ProjectError(404, 'Project not found')
      }

      return redactFinancial(record, 'budget', canReadFinancial(access.role))
    }, {
      isolationLevel: 'RepeatableRead'
    })
  }


export async function updateProject(
  ownerId: string,
  workspaceId: string,
  id: string,
  data: UpdateProjectInput
) {
  try {
    return await prisma.$transaction(async tx => {
      await lockCrmWorkspace(tx, workspaceId)
      const access = await resolveAccess(tx, ownerId, workspaceId)
      const scope = enforceAccess(() => projectUpdateScope(access))
      const existing = await tx.project.findFirst({
        where: { id, AND: [scope] }
      })

      if (!existing) {
        throw new ProjectError(404, 'Project not found')
      }

      if (data.budget !== undefined && !canWriteFinancial(access.role)) throw new ProjectError(403, 'Financial write forbidden')
      if (data.clientId !== undefined) {
        await verifyClient(tx, ownerId, workspaceId, data.clientId)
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

      const updated = await tx.project.update({
        where: { id, AND: [scope] },
        data: {
          ...data,
          startDate,
          dueDate,
          completedAt
        },
        include: projectInclude
      })
      if (existing.dueDate?.getTime() !== updated.dueDate?.getTime() ||
          updated.status === 'COMPLETED' || updated.status === 'CANCELLED') {
        await tx.notification.deleteMany({
          where: { workspaceId, projectId: updated.id, reminderDay: { not: null } }
        })
      }
      const fields = auditFields(data)
      await recordAudit(tx, ownerId, workspaceId, updated.id, existing.status !== updated.status
        ? { entity: 'Project', action: 'STATUS_CHANGED', metadata: { from: existing.status, to: updated.status, fields } }
        : { entity: 'Project', action: 'UPDATED', metadata: { fields } })
      return redactFinancial(updated, 'budget', canReadFinancial(access.role))
    }, {
      isolationLevel: 'ReadCommitted'
    })
  } catch (error) {
    handleDatabaseError(error)
  }
}

export async function deleteProject(
  ownerId: string,
  workspaceId: string,
  id: string
) {
    try {
      await prisma.$transaction(async tx => {
        await lockCrmWorkspace(tx, workspaceId)

        const access = await resolveAccess(tx, ownerId, workspaceId)

        enforceAccess(() => requireCrmDelete(access))

        const target = await tx.project.findFirst({ where: { id, workspaceId }, select: { id: true } })
        if (!target) throw new ProjectError(404, 'Project not found')
        await recordAudit(tx, ownerId, workspaceId, target.id, { entity: 'Project', action: 'DELETED', metadata: {} })
        const result = await tx.project.deleteMany({
          where: { id, workspaceId }
        })

        if (result.count === 0) {
          throw new ProjectError(404, 'Project not found')
        }
      }, {
        isolationLevel: 'ReadCommitted'
      })
    } catch (error) {
      handleDatabaseError(error)
    }
  }
