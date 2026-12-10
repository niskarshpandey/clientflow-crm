import { auditFields, recordAudit } from '../audit/audit.service'
import { canReadFinancial, canWriteFinancial, redactFinancial } from '../rbac/financial-access'
import { resolveCrmAccess } from '../rbac/crm-access'
import { resolveContactScope, type ContactOperation } from '../rbac/contact-access'
import { CrmAccessError } from '../rbac/crm-access'
import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'

import type {
  CreateLeadInput,
  UpdateLeadInput,
  LeadQueryInput
} from './lead.validation'

export class LeadError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message)
  }
}


async function contactScope(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
  operation: ContactOperation
) {
  try {
    return await resolveContactScope(
      tx, userId, workspaceId, operation
    )
  } catch (error) {
    if (error instanceof CrmAccessError) {
      throw new LeadError(403, error.message)
    }
    throw error
  }
}

export async function createLead(
  ownerId: string,
  workspaceId: string,
  data: CreateLeadInput
) {
  return prisma.$transaction(async tx => {
    await contactScope(tx, ownerId, workspaceId, 'create')
    const access = await resolveCrmAccess(tx, ownerId, workspaceId)
    if (data.value !== undefined && !canWriteFinancial(access.role)) throw new LeadError(403, 'Financial write forbidden')

    const created = await tx.lead.create({
        data: {
          ...data,
          ownerId, workspaceId
        }
      })
    await recordAudit(tx, ownerId, workspaceId, created.id, { entity: 'Lead', action: 'CREATED', metadata: { status: created.status } })
    return redactFinancial(created, 'value', canReadFinancial(access.role))
  }, {
    isolationLevel: 'ReadCommitted'
  })
}

export async function getLeads(
  ownerId: string,
  workspaceId: string,
  query: LeadQueryInput
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'read')
    const access = await resolveCrmAccess(tx, ownerId, workspaceId)

    const { search, status, priority, page, limit } = query

      const where: Prisma.LeadWhereInput = {
        ...scope
      }

      if (status) {
        where.status = status
      }

      if (priority) {
        where.priority = priority
      }

      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { company: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search, mode: 'insensitive' } }
        ]
      }

      const [leads, total] = await Promise.all([
        tx.lead.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' }
          ]
        }),

        tx.lead.count({ where })
      ])

      return {
        leads: leads.map(record => redactFinancial(record, 'value', canReadFinancial(access.role))),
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

export async function getLeadById(
  ownerId: string,
  workspaceId: string,
  id: string
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'read')
    const access = await resolveCrmAccess(tx, ownerId, workspaceId)

    const lead = await tx.lead.findFirst({
        where: {
          id,
          ...scope
        }
      })

      if (!lead) {
        throw new LeadError(404, 'Lead not found')
      }

      return redactFinancial(lead, 'value', canReadFinancial(access.role))
  }, {
    isolationLevel: 'RepeatableRead'
  })
}

export async function updateLead(
  ownerId: string,
  workspaceId: string,
  id: string,
  data: UpdateLeadInput
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'update')
    const access = await resolveCrmAccess(tx, ownerId, workspaceId)
    if (data.value !== undefined && !canWriteFinancial(access.role)) throw new LeadError(403, 'Financial write forbidden')

    try {
        const existing = await tx.lead.findFirstOrThrow({
          where: { id, ...scope }, select: { status: true }
        })
        const updated = await tx.lead.update({
          where: {
            id,
            ...scope
          },
          data
        })
        const fields = auditFields(data)
        await recordAudit(tx, ownerId, workspaceId, updated.id, existing.status !== updated.status
          ? { entity: 'Lead', action: 'STATUS_CHANGED', metadata: { from: existing.status, to: updated.status, fields } }
          : { entity: 'Lead', action: 'UPDATED', metadata: { fields } })
        return redactFinancial(updated, 'value', canReadFinancial(access.role))
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2025'
        ) {
          throw new LeadError(404, 'Lead not found')
        }

        throw error
      }
  }, {
    isolationLevel: 'ReadCommitted'
  })
}

export async function deleteLead(
  ownerId: string,
  workspaceId: string,
  id: string
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'delete')

    const target = await tx.lead.findFirst({ where: { id, ...scope }, select: { id: true } })
    if (!target) throw new LeadError(404, 'Lead not found')
    await recordAudit(tx, ownerId, workspaceId, target.id, { entity: 'Lead', action: 'DELETED', metadata: {} })
    const result = await tx.lead.deleteMany({
        where: {
          id,
          ...scope
        }
      })

      if (result.count === 0) {
        throw new LeadError(404, 'Lead not found')
      }
  }, {
    isolationLevel: 'ReadCommitted'
  })
}
