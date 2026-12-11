import { utcDay } from '../calendar/dates'
import type { AuditAction, AuditEntity, NotificationType, Prisma } from '../../generated/prisma/client'
import { projectReadScope, taskReadScope, type CrmAccessContext } from '../rbac/crm-access'

export const defaults = { assignments: true, updates: true, deadlines: true, team: true }
type Category = keyof typeof defaults
type Tx = Prisma.TransactionClient

export function inboxScope(access: CrmAccessContext): Prisma.NotificationWhereInput {
  const teamTypes: NotificationType[] = ['ROLE_CHANGED', 'WORKSPACE_RENAMED']
  if (access.role === 'ADMIN') teamTypes.push('INVITATION_ACCEPTED', 'MEMBER_REMOVED')
  return {
    workspaceId: access.workspaceId,
    memberId: access.memberId,
    NOT: { type: { in: ['TASK_DUE', 'PROJECT_DUE'] }, reminderDay: { lt: utcDay(new Date()) } },
    OR: [
      { type: { in: teamTypes } },
      { project: { is: projectReadScope(access) } },
      { task: { is: taskReadScope(access) } }
    ]
  }
}

// Recipients are resolved inside the caller's workspace-locked transaction.
// Every CRM alert requires an active assignment, even for administrators.
export async function deliver(
  tx: Tx, workspaceId: string, actor: string | null, type: NotificationType,
  eventKey: string, category: Category | null, recipients: Prisma.WorkspaceMemberWhereInput,
  target: { projectId?: string; taskId?: string; reminderDay?: Date } = {}
) {
  const members = await tx.workspaceMember.findMany({
    where: {
      workspaceId, ...(actor && { userId: { not: actor } }), AND: [recipients],
      ...(category && { OR: [{ preference: null }, { preference: { [category]: true } }] })
    },
    select: { id: true }
  })
  if (!members.length) return
  await tx.notification.createMany({
    data: members.map(({ id }) => ({
      workspaceId, memberId: id, type, eventKey, ...target,
      priority: category === null || category === 'assignments' || type.endsWith('_OVERDUE') ? 'HIGH' : 'NORMAL'
    })),
    skipDuplicates: true
  })
}

export async function notifyAssignment(
  tx: Tx, workspaceId: string, actor: string, kind: 'project' | 'task',
  id: string, version: number, members: string[]
) {
  const project = kind === 'project'
  const assigned = project
    ? { projectAssignments: { some: { projectId: id, workspaceId } } }
    : { taskAssignments: { some: { taskId: id, workspaceId } } }
  await deliver(tx, workspaceId, actor, project ? 'PROJECT_ASSIGNED' : 'TASK_ASSIGNED',
    `${kind}:${id}:${version}`, 'assignments', { id: { in: members }, ...assigned },
    project ? { projectId: id } : { taskId: id })
}

export async function notifyEvent(
  tx: Tx, workspaceId: string, actor: string, id: string, eventKey: string,
  entity: AuditEntity, action: AuditAction
) {
  if (action === 'STATUS_CHANGED' && entity === 'Project') {
    await deliver(tx, workspaceId, actor, 'PROJECT_STATUS', eventKey, 'updates',
      { projectAssignments: { some: { projectId: id, workspaceId } } }, { projectId: id })
  } else if (action === 'STATUS_CHANGED' && entity === 'Task') {
    await deliver(tx, workspaceId, actor, 'TASK_STATUS', eventKey, 'updates',
      { taskAssignments: { some: { taskId: id, workspaceId } } }, { taskId: id })
  } else if (action === 'ROLE_CHANGED') {
    await deliver(tx, workspaceId, actor, 'ROLE_CHANGED', eventKey, null, { id })
  } else if (action === 'ACCEPTED' || action === 'REMOVED') {
    await deliver(tx, workspaceId, actor, action === 'ACCEPTED' ? 'INVITATION_ACCEPTED' : 'MEMBER_REMOVED',
      eventKey, 'team', { role: 'ADMIN' })
  } else if (action === 'RENAMED') {
    await deliver(tx, workspaceId, actor, 'WORKSPACE_RENAMED', eventKey, 'team', { role: 'ADMIN' })
  }
}
