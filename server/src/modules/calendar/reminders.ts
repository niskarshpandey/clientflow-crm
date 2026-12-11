import { prisma } from '../../config/prisma'
import { deliver } from '../notifications/service'
import { addDays, openStatuses, utcDay } from './dates'

export interface WindowDays { ahead: number; overdue: number }

// Re-read each bounded page after acquiring the same lock as CRM writers.
// A restarted scan starts at the beginning. Unique delivery keys survive it.
export async function scanWorkspace(workspaceId: string, now: Date, windows: WindowDays,
  stopping: () => boolean = () => false) {
  const today = utcDay(now)
  const size = 25
  for (const kind of ['project', 'task'] as const) {
    let after = ''
    while (!stopping()) {
      const cursor: string | null = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id=${workspaceId} FOR UPDATE`
        const criteria = {
          where: {
            workspaceId, id: { gt: after }, status: { notIn: openStatuses() },
            dueDate: { lt: addDays(today, windows.ahead + 1) }
          },
          orderBy: { id: 'asc' as const }, take: size,
          select: { id: true, dueDate: true, ownerId: true }
        }
        const project = kind === 'project'
        const rows = project ? await tx.project.findMany(criteria) : await tx.task.findMany(criteria)
        for (const row of rows) {
          if (!row.dueDate) continue
          const reminderDay = utcDay(row.dueDate)
          const late = reminderDay < today
          if (late && reminderDay > addDays(today, -windows.overdue)) continue
          const type = project ? (late ? 'PROJECT_OVERDUE' : 'PROJECT_DUE') : (late ? 'TASK_OVERDUE' : 'TASK_DUE')
          const assigned = project
            ? { projectAssignments: { some: { workspaceId, projectId: row.id } } }
            : { taskAssignments: { some: { workspaceId, taskId: row.id } } }
          await deliver(tx, workspaceId, null, type, `${type}:${row.id}:${reminderDay.toISOString()}`,
            'deadlines', { OR: [assigned, { role: 'ADMIN', userId: row.ownerId }] },
            { reminderDay, ...(project ? { projectId: row.id } : { taskId: row.id }) })
        }
        return rows.length === size ? rows[size - 1].id : null
      }, { isolationLevel: 'ReadCommitted', timeout: 15000 })
      if (!cursor) break
      after = cursor
    }
  }
}
