import { notifyEvent } from '../notifications/service'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'
import { z } from 'zod'
import {
  ClientStatus, LeadStatus, ProjectStatus, TaskStatus, WorkspaceRole,
  type AuditAction, type AuditEntity, type Prisma
} from '../../generated/prisma/client'

const requests = new AsyncLocalStorage<string>()

export const auditRequestContext: RequestHandler = (_req, res, next) => {
  const id = randomUUID()
  res.setHeader('X-Request-Id', id)
  requests.run(id, next)
}

const fields = z.enum([
  'name', 'title', 'company', 'email', 'phone', 'source', 'priority', 'status',
  'notes', 'industry', 'address', 'website', 'description', 'clientId',
  'projectId', 'startDate', 'dueDate', 'estimatedHours', 'actualHours'
])

// Only field names are retained. Values and unlisted keys never enter metadata.
export function auditFields(input: object) {
  return fields.options.filter(key => Object.hasOwn(input, key))
}

const empty = z.strictObject({})
const update = z.strictObject({ fields: z.array(fields) })
const role = z.strictObject({ role: z.enum(WorkspaceRole) })
const roleChange = z.strictObject({ from: z.enum(WorkspaceRole), to: z.enum(WorkspaceRole) })
const counts = z.strictObject({ added: z.int().nonnegative(), removed: z.int().nonnegative() })

function crm<S extends Record<string, string>>(statuses: S) {
  return {
    CREATED: z.strictObject({ status: z.enum(statuses) }),
    UPDATED: update,
    DELETED: empty,
    STATUS_CHANGED: z.strictObject({
      from: z.enum(statuses), to: z.enum(statuses), fields: z.array(fields)
    })
  }
}

// A status transition summarizes the entire edit. Conversion and creation of a
// workspace/project include their resulting client/membership/initial assignment.
// Each invitation cancelled by a role change has its own historical target.
const definitions = {
  Lead: { ...crm(LeadStatus), CONVERTED: empty },
  Client: crm(ClientStatus),
  Project: { ...crm(ProjectStatus), ASSIGNMENTS_CHANGED: counts },
  Task: { ...crm(TaskStatus), ASSIGNMENTS_CHANGED: counts },
  Workspace: { CREATED: empty, RENAMED: empty },
  WorkspaceInvitation: { INVITED: role, CANCELLED: empty, ACCEPTED: role },
  WorkspaceMember: { ROLE_CHANGED: roleChange, REMOVED: role }
} satisfies Record<AuditEntity, Partial<Record<AuditAction, z.ZodType>>>

type Definitions = typeof definitions
type Event = {
  [E in AuditEntity]: {
    [A in keyof Definitions[E]]: {
      entity: E
      action: A
      metadata: Definitions[E][A] extends z.ZodType ? z.input<Definitions[E][A]> : never
    }
  }[keyof Definitions[E]]
}[AuditEntity]

export function safeAuditMetadata(entity: AuditEntity, action: AuditAction, input: unknown) {
  const rules: Partial<Record<AuditAction, z.ZodType<Prisma.InputJsonObject>>> = definitions[entity]
  const rule = rules[action]
  if (!rule) throw new Error('Invalid audit event')
  return rule.parse(input)
}

export async function recordAudit(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  workspaceId: string,
  entityId: string,
  event: Event
) {
  const metadata = safeAuditMetadata(event.entity, event.action, event.metadata)
  const actor = await tx.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId, userId: actorUserId } },
    select: { role: true }
  })
  const entry = await tx.auditLog.create({
    select: { id: true },
    data: {
      workspaceId, actorUserId, actorRole: actor.role, entityId,
      entityType: event.entity, action: event.action, metadata,
      entityLabel: event.entity + ' ' + entityId.slice(0, 8),
      requestId: requests.getStore()
    }
  })
  await notifyEvent(tx, workspaceId, actorUserId, entityId, entry.id, event.entity, event.action)
}
