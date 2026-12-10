import { z } from 'zod'
import { AuditAction, AuditEntity, Prisma, type AuditLog } from '../../generated/prisma/client'
import { prisma } from '../../config/prisma'
import { resolveCrmAccess, CrmAccessError, type CrmAccessContext } from '../rbac/crm-access'
import { hasPermission, PERMISSIONS } from '../rbac/permissions'
import { safeAuditMetadata } from './audit.service'

const positive = (max: number) => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().max(max))
export const historyQuery = z.strictObject({
  action: z.enum(AuditAction).optional(),
  entity: z.enum(AuditEntity).optional(),
  actor: z.uuid().optional(),
  start: z.iso.date().optional(),
  end: z.iso.date().optional(),
  search: z.union([z.string().regex(/^[a-f0-9]{4,8}$/i), z.uuid()]).transform(s => s.toLowerCase()).optional(),
  page: positive(1000000).default(1),
  limit: positive(50).default(20),
  snapshot: z.uuid().optional()
}).refine(q => !q.start || !q.end || q.start <= q.end)
  .refine(q => q.page === 1 || q.snapshot !== undefined)

type Query = z.output<typeof historyQuery>
type Row = Pick<AuditLog, 'id' | 'actorUserId' | 'actorRole' | 'action' | 'entityId' | 'entityType' | 'metadata' | 'createdAt'>

function visibility(access: CrmAccessContext, userId: string) {
  if (hasPermission(access.role, PERMISSIONS.CRM_READ_ALL)) return Prisma.sql`TRUE`
  const member = access.memberId
  const eligible = []
  if (hasPermission(access.role, PERMISSIONS.CONTACTS_READ_OWN)) {
    eligible.push(Prisma.sql`(a."entityType" = 'Lead' AND EXISTS (
      SELECT 1 FROM "Lead" l WHERE l.id=a."entityId" AND l."workspaceId"=a."workspaceId" AND l."ownerId"=${userId}))`)
    eligible.push(Prisma.sql`(a."entityType" = 'Client' AND EXISTS (
      SELECT 1 FROM "Client" c WHERE c.id=a."entityId" AND c."workspaceId"=a."workspaceId" AND c."ownerId"=${userId}))`)
  }
  if (hasPermission(access.role, PERMISSIONS.CRM_UPDATE_ASSIGNED)) {
    eligible.push(Prisma.sql`(a."entityType" = 'Project' AND EXISTS (
      SELECT 1 FROM "ProjectAssignment" p WHERE p."projectId"=a."entityId" AND p."workspaceId"=a."workspaceId" AND p."memberId"=${member}))`)
  }
  if (hasPermission(access.role, PERMISSIONS.TASK_UPDATE_ASSIGNED_STATUS)) {
    const permitted = access.role === 'USER'
      ? Prisma.sql`(a.action='STATUS_CHANGED' OR (a.action='UPDATED' AND a.metadata->'fields'='["status"]'::jsonb))`
      : Prisma.sql`TRUE`
    eligible.push(Prisma.sql`(a."entityType"='Task' AND ${permitted} AND EXISTS (
      SELECT 1 FROM "TaskAssignment" t WHERE t."taskId"=a."entityId" AND t."workspaceId"=a."workspaceId" AND t."memberId"=${member}))`)
  }
  if (!eligible.length) throw new CrmAccessError()
  return Prisma.sql`a."actorUserId"=${userId} AND a.action <> 'DELETED' AND (${Prisma.join(eligible, ' OR ')})`
}

export async function history(userId: string, workspaceId: string, q: Query) {
  return prisma.$transaction(async tx => {
    const access = await resolveCrmAccess(tx, userId, workspaceId)
    const admin = access.role === 'ADMIN'
    if (q.actor && !admin) throw new CrmAccessError()
    const predicates = [Prisma.sql`a."workspaceId"=${workspaceId}`, visibility(access, userId)]
    if (q.actor) predicates.push(Prisma.sql`a."actorUserId"=${q.actor}`)
    if (q.entity) predicates.push(Prisma.sql`a."entityType"=${q.entity}::"AuditEntity"`)
    if (q.action) predicates.push(Prisma.sql`a.action=${q.action}::"AuditAction"`)
    if (q.start) predicates.push(Prisma.sql`a."createdAt">=${new Date(q.start)}`)
    if (q.end) predicates.push(Prisma.sql`a."createdAt"<${new Date(Date.parse(q.end) + 86400000)}`)
    if (q.search) predicates.push(Prisma.sql`a."entityId" LIKE ${q.search + '%'}`)
    const where = Prisma.join(predicates, ' AND ')
    // Resolve even a supplied anchor through the same authorized, filtered set.
    // Its UUID is a visible event ID, never a global sequence/count.
    const anchor = await tx.$queryRaw<{id: string; position: bigint}[]>`
      SELECT a.id,a.position FROM "AuditLog" a WHERE ${where}
      ${q.snapshot ? Prisma.sql`AND a.id=${q.snapshot}::uuid` : Prisma.empty}
      ORDER BY a.position DESC LIMIT 1`
    if (!anchor.length) return { items: [], total: 0, snapshot: null, page: q.page, limit: q.limit }
    const bounded = Prisma.sql`${where} AND a.position<=${anchor[0].position}`
    const [{ total }] = await tx.$queryRaw<{total: bigint}[]>`SELECT count(*) AS total FROM "AuditLog" a WHERE ${bounded}`
    const rows = await tx.$queryRaw<Row[]>`
      SELECT a.id,a."actorUserId",a."actorRole",a.action,a."entityId",a."entityType",a.metadata,a."createdAt"
      FROM "AuditLog" a WHERE ${bounded} ORDER BY a."createdAt" DESC,a.id DESC
      LIMIT ${q.limit} OFFSET ${(q.page-1)*q.limit}`
    const items = rows.map(row => {
      const metadata = safeAuditMetadata(row.entityType, row.action, row.metadata)
      // A downgraded employee can see only the status part of a past mixed edit.
      if (access.role === 'USER' && 'fields' in metadata) {
        return dto(row, { ...metadata, fields: ['status'] }, userId, admin)
      }
      return dto(row, metadata, userId, admin)
    })
    return { items, total: Number(total), snapshot: anchor[0].id, page: q.page, limit: q.limit }
  }, { isolationLevel: 'RepeatableRead' })
}

function dto(row: Row, metadata: Prisma.InputJsonObject, userId: string, admin: boolean) {
  return {
    id: row.id, entity: row.entityType, entityId: row.entityId,
    action: row.action, createdAt: row.createdAt.toISOString(), metadata,
    actor: { self: row.actorUserId === userId, ...(admin ? { id: row.actorUserId, role: row.actorRole } : {}) }
  }
}
