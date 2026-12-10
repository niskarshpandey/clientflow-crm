import { auditFields, recordAudit } from '../audit/audit.service'
import { resolveContactScope, type ContactOperation } from '../rbac/contact-access'
import { CrmAccessError } from '../rbac/crm-access'
import { prisma } from '../../config/prisma'

import type { Prisma } from '../../generated/prisma/client'

import type {
  CreateClientInput,
  UpdateClientInput,
  ClientQueryInput
} from './client.validation'

import { createClientSchema } from './client.validation'

export class ClientError extends Error {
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
      throw new ClientError(403, error.message)
    }
    throw error
  }
}

export async function createClient(
  ownerId: string,
  workspaceId: string,
  data: CreateClientInput
) {
  return prisma.$transaction(async tx => {
    await contactScope(tx, ownerId, workspaceId, 'create')

    const created = await tx.client.create({
        data: {
          ...data,
          ownerId, workspaceId
        }
      })
    await recordAudit(tx, ownerId, workspaceId, created.id, { entity: 'Client', action: 'CREATED', metadata: { status: created.status } })
    return created
  }, {
    isolationLevel: 'ReadCommitted'
  })
}

export async function getClients(
  ownerId: string,
  workspaceId: string,
  query: ClientQueryInput
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'read')

    const { search, status, page, limit } = query

      const where: Prisma.ClientWhereInput = {
        ...scope
      }

      if (status) {
        where.status = status
      }

      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { company: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search, mode: 'insensitive' } },
          { industry: { contains: search, mode: 'insensitive' } }
        ]
      }

      const [clients, total] = await Promise.all([
        tx.client.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' }
          ]
        }),

        tx.client.count({ where })
      ])

      return {
        clients,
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

export async function getClientById(
  ownerId: string,
  workspaceId: string,
  id: string
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'read')

    const client = await tx.client.findFirst({
        where: { id, ...scope }
      })

      if (!client) {
        throw new ClientError(404, 'Client not found')
      }

      return client
  }, {
    isolationLevel: 'RepeatableRead'
  })
}

export async function updateClient(
  ownerId: string,
  workspaceId: string,
  id: string,
  data: UpdateClientInput
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'update')

    try {
        const existing = await tx.client.findFirstOrThrow({
          where: { id, ...scope }, select: { status: true }
        })
        const updated = await tx.client.update({
          where: { id, ...scope },
          data
        })
        const fields = auditFields(data)
        await recordAudit(tx, ownerId, workspaceId, updated.id, existing.status !== updated.status
          ? { entity: 'Client', action: 'STATUS_CHANGED', metadata: { from: existing.status, to: updated.status, fields } }
          : { entity: 'Client', action: 'UPDATED', metadata: { fields } })
        return updated
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2025'
        ) {
          throw new ClientError(404, 'Client not found')
        }

        throw error
      }
  }, {
    isolationLevel: 'ReadCommitted'
  })
}

export async function deleteClient(
  ownerId: string,
  workspaceId: string,
  id: string
) {
  return prisma.$transaction(async tx => {
    const scope = await contactScope(tx, ownerId, workspaceId, 'delete')

    try {
        const target = await tx.client.findFirst({ where: { id, ...scope }, select: { id: true } })
        if (!target) throw new ClientError(404, 'Client not found')
        await recordAudit(tx, ownerId, workspaceId, target.id, { entity: 'Client', action: 'DELETED', metadata: {} })
        const result = await tx.client.deleteMany({
          where: {
            id,
            ...scope
          }
        })

        if (result.count === 0) {
          throw new ClientError(404, 'Client not found')
        }
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2003'
        ) {
          throw new ClientError(
            409,
            'Cannot delete client with linked projects'
          )
        }

        throw error
      }
  }, {
    isolationLevel: 'ReadCommitted'
  })
}

export async function convertLeadToClient(
  ownerId: string,
  workspaceId: string,
  leadId: string
) {
  try {
    return await prisma.$transaction(async tx => {
      const scope = await contactScope(
        tx, ownerId, workspaceId, 'convert'
      )
      const lead = await tx.lead.findFirst({
        where: {
          id: leadId,
          ...scope
        }
      })

      if (!lead) {
        throw new ClientError(404, 'Lead not found')
      }

      if (lead.status !== 'WON') {
        throw new ClientError(
          400,
          'Only WON leads can be converted to clients'
        )
      }

      const existingClient = await tx.client.findUnique({
        where: { leadId, workspaceId }
      })

      if (existingClient) {
        throw new ClientError(
          409,
          'Lead has already been converted'
        )
      }

      const validated = createClientSchema.safeParse({
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        company: lead.company,
        notes: lead.notes,
        status: 'ACTIVE'
      })

      if (!validated.success) {
        throw new ClientError(
          400,
          'Correct invalid lead details before conversion'
        )
      }

      const converted = await tx.client.create({
        data: {
          ...validated.data,
          ownerId, workspaceId,
          leadWorkspaceId: workspaceId,
          leadId
        }
      })
      await recordAudit(tx, ownerId, workspaceId, lead.id, { entity: 'Lead', action: 'CONVERTED', metadata: {} })
      return converted
    }, {
      // Membership and lead reads must see commits made while waiting for the workspace lock.
      isolationLevel: 'ReadCommitted'
    })
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error
    ) {
      if (error.code === 'P2002') {
        throw new ClientError(
          409,
          'Lead has already been converted'
        )
      }

      if (error.code === 'P2034') {
        throw new ClientError(
          409,
          'Concurrent update detected. Please retry.'
        )
      }
    }

    throw error
  }
}
