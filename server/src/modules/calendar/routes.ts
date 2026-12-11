import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/prisma'
import { authenticate } from '../../middlewares/auth.middleware'
import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'
import { projectReadScope, resolveCrmAccess, taskReadScope } from '../rbac/crm-access'
import { projectStatusSchema } from '../projects/project.validation'
import { taskPrioritySchema, taskStatusSchema } from '../tasks/task.validation'
import { addDays, dayMs, deadlineGroup, openStatuses, utcDay } from './dates'

const router = Router()
const query = z.strictObject({
  start: z.iso.date(), end: z.iso.date(),
  kind: z.enum(['project', 'task']).optional(),
  priority: taskPrioritySchema.optional(),
  status: z.union([taskStatusSchema, projectStatusSchema]).optional(),
  assigned: z.literal('me').optional(),
  period: z.enum(['today', 'upcoming', 'overdue']).optional()
}).refine(q => q.start <= q.end && Date.parse(q.end) - Date.parse(q.start) < 42 * dayMs)

router.get('/', authenticate, requireActiveWorkspace, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  const parsed = query.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Choose valid filters and up to 42 calendar days.' })
    return
  }
  const { workspaceId, userId } = res.locals
  const { start, end, kind, priority, status, assigned, period } = parsed.data
  const today = utcDay(new Date())
  const tomorrow = addDays(today, 1)
  const data = await prisma.$transaction(async tx => {
    const access = await resolveCrmAccess(tx, userId, workspaceId)
    const from = new Date(start)
    const until = addDays(new Date(end), 1)
    const min = period === 'today' ? today : period === 'upcoming' ? tomorrow : from
    const max = period === 'today' ? tomorrow : period === 'overdue' ? today : until
    const common = {
      priority, dueDate: { gte: from > min ? from : min, lt: until < max ? until : max },
      ...(assigned && { assignments: { some: { workspaceId, memberId: access.memberId } } })
    }
    const select = { id: true, dueDate: true, status: true, priority: true } as const
    const orderBy = [{ dueDate: 'asc' as const }, { id: 'asc' as const }]
    const projectStatus = projectStatusSchema.safeParse(status)
    const taskStatus = taskStatusSchema.safeParse(status)
    const excluded = period ? openStatuses() : []
    const projects = kind === 'task' || (status && !projectStatus.success) ? [] : await tx.project.findMany({
      where: { AND: [projectReadScope(access), common], status: { equals: projectStatus.data, notIn: excluded } },
      select: { ...select, name: true }, orderBy, take: 501
    })
    const tasks = kind === 'project' || (status && !taskStatus.success) ? [] : await tx.task.findMany({
      where: { AND: [taskReadScope(access), common], status: { equals: taskStatus.data, notIn: excluded } },
      select: { ...select, title: true }, orderBy, take: 501
    })
    const rows = [
      ...projects.map(({ name, ...item }) => ({ ...item, title: name, kind: 'project' })),
      ...tasks.map(item => ({ ...item, kind: 'task' }))
    ].sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime() || a.id.localeCompare(b.id))
    return {
      today: today.toISOString().slice(0, 10), truncated: rows.length > 500,
      items: rows.slice(0, 500).map(item => ({
        ...item, day: item.dueDate!.toISOString().slice(0, 10),
        group: deadlineGroup(item.dueDate!, item.status, today)
      }))
    }
  }, { isolationLevel: 'RepeatableRead' })
  res.json({ success: true, data })
})
export default router
