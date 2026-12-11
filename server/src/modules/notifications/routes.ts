import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { authenticate } from '../../middlewares/auth.middleware'
import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'
import { resolveCrmAccess, type CrmAccessContext } from '../rbac/crm-access'
import { defaults, inboxScope } from './service'

const router = Router()
router.use(authenticate, requireActiveWorkspace)
const positive = (max: number) => z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().max(max))
const list = z.strictObject({
  page: positive(100000).default(1), limit: positive(50).default(20),
  unread: z.enum(['true','false']).optional()
})
const prefs = z.strictObject({
  assignments: z.boolean(), updates: z.boolean(), deadlines: z.boolean(), team: z.boolean()
})
const none = z.strictObject({})
const prefSelect = { assignments: true, updates: true, deadlines: true, team: true } as const

function endpoint<T>(schema: z.ZodType<T>, run: (
  tx: Prisma.TransactionClient, access: CrmAccessContext, input: T
) => Promise<unknown>): RequestHandler {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    const reading = req.method === 'GET' || req.method === 'HEAD'
    const input = schema.safeParse(reading ? req.query : req.body ?? {})
    if (!input.success || (!reading && Object.keys(req.query).length)) {
      res.status(400).json({ success: false, message: 'Invalid notification request' })
      return
    }
    const { workspaceId, userId } = res.locals
    const data = await prisma.$transaction(async tx => {
      if (!reading) await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${workspaceId} FOR UPDATE`
      const access = await resolveCrmAccess(tx, userId, workspaceId)
      return run(tx, access, input.data)
    }, { isolationLevel: reading ? 'RepeatableRead' : 'ReadCommitted' })
    if (data === null) {
      res.status(404).json({ success: false, message: 'Notification unavailable' })
      return
    }
    res.json({ success: true, data })
  }
}

router.get('/', endpoint(list, async (tx, access, { page, limit, unread }) => {
  const scope = inboxScope(access)
  const where = unread === 'true' ? { ...scope, readAt: null } : scope
  const unreadCount = await tx.notification.count({ where: { ...scope, readAt: null } })
  const total = unread === 'true' ? unreadCount : await tx.notification.count({ where })
  const items = await tx.notification.findMany({
    where, skip: (page - 1) * limit, take: limit,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, type: true, priority: true, reminderDay: true, createdAt: true, readAt: true, projectId: true, taskId: true }
  })
  return { items, total, page, limit, unreadCount }
}))
router.get('/unread-count', endpoint(none, async (tx, access) => ({
  unreadCount: await tx.notification.count({ where: { ...inboxScope(access), readAt: null } })
})))
router.get('/preferences', endpoint(none, async (tx, { memberId }) =>
  (await tx.notificationPreference.findUnique({ where: { memberId }, select: prefSelect })) ?? defaults))
router.put('/preferences', endpoint(prefs, async (tx, { memberId, workspaceId }, input) =>
  tx.notificationPreference.upsert({
    where: { memberId }, create: { workspaceId, memberId, ...input }, update: input, select: prefSelect
  })))
router.patch('/read-all', endpoint(none, async (tx, access) =>
  tx.notification.updateMany({ where: { ...inboxScope(access), readAt: null }, data: { readAt: new Date() } })))
router.patch('/:id/read', (req, res, next) => {
  const id = z.uuid().safeParse(req.params.id)
  if (!id.success) {
    res.status(400).json({ success: false, message: 'Invalid notification ID' })
    return
  }
  return endpoint(z.strictObject({ read: z.boolean().default(true) }), async (tx, access, { read }) => {
    const where = { ...inboxScope(access), id: id.data }
    const row = await tx.notification.findFirst({ where, select: { readAt: true } })
    if (!row) return null
    const readAt = read ? row.readAt ?? new Date() : null
    await tx.notification.updateMany({ where, data: { readAt } })
    return { readAt }
  })(req, res, next)
})
export default router
