import { utcDay, addDays, openStatuses } from '../calendar/dates'
import { resolveCrmAccess, projectReadScope, taskReadScope } from '../rbac/crm-access'
import { hasPermission, PERMISSIONS } from '../rbac/permissions'
import { canReadFinancial, redactFinancial } from '../rbac/financial-access'
import { prisma } from '../../config/prisma'

import { Prisma } from '../../generated/prisma/client'

export async function getDashboardOverview(ownerId: string, workspaceId: string) {
  return prisma.$transaction(async tx => {
  const access = await resolveCrmAccess(tx, ownerId, workspaceId)
  const financial = canReadFinancial(access.role)
  const contacts = hasPermission(access.role, PERMISSIONS.CONTACTS_READ_ALL) ? { workspaceId } : hasPermission(access.role, PERMISSIONS.CONTACTS_READ_OWN) ? { workspaceId, ownerId } : { workspaceId, id: { in: [] as string[] } }
  const projects = projectReadScope(access)
  const tasks = taskReadScope(access)
  const now = new Date()

  const today = utcDay(now)
  const upcomingUntil = addDays(today, 8)

  const [
    overdueTasks,
    openPipeline,
    wonPipeline,
    projectBudget,
    leadDistribution,
    clientDistribution,
    projectDistribution,
    taskDistribution,
    recentLeads,
    recentProjects,
    recentTasks,
    upcomingProjects,
    upcomingTasks
  ] = await Promise.all([
    tx.task.count({
      where: { ...tasks,
        dueDate: {
          lt: today
        },
        status: {
          notIn: openStatuses()
        }
      }
    }),

    financial ? tx.lead.aggregate({
      where: { ...contacts,
        status: {
          notIn: ['WON', 'LOST']
        }
      },
      _sum: {
        value: true
      }
    }) : Promise.resolve({ _sum: { value: null } }),

    financial ? tx.lead.aggregate({
      where: { ...contacts,
        status: 'WON'
      },
      _sum: {
        value: true
      }
    }) : Promise.resolve({ _sum: { value: null } }),

    financial ? tx.project.aggregate({
      where: { ...projects,
        status: {
          not: 'CANCELLED'
        }
      },
      _sum: {
        budget: true
      }
    }) : Promise.resolve({ _sum: { budget: null } }),

    tx.lead.groupBy({
      by: ['status'],
      where: { ...contacts },
      _count: {
        _all: true
      }
    }),

    tx.client.groupBy({
      by: ['status'],
      where: { ...contacts },
      _count: {
        _all: true
      }
    }),

    tx.project.groupBy({
      by: ['status'],
      where: { ...projects },
      _count: {
        _all: true
      }
    }),

    tx.task.groupBy({
      by: ['status'],
      where: { ...tasks },
      _count: {
        _all: true
      }
    }),

    tx.lead.findMany({
      where: { ...contacts },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' }
      ],
      take: 5,
      select: {
        id: true,
        name: true,
        company: true,
        status: true,
        priority: true,
        value: true,
        createdAt: true
      }
    }),

    tx.project.findMany({
      where: { ...projects },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' }
      ],
      take: 5,
      select: {
        id: true,
        name: true,
        status: true,
        priority: true,
        budget: true,
        dueDate: true,
        createdAt: true,
        client: {
          select: {
            id: true,
            name: true
          }
        }
      }
    }),

    tx.task.findMany({
      where: { ...tasks },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' }
      ],
      take: 5,
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        createdAt: true,
        project: {
          select: {
            id: true,
            name: true
          }
        }
      }
    }),

    tx.project.findMany({
      where: { ...projects,
        status: {
          notIn: openStatuses()
        },
        dueDate: {
          gte: today,
          lt: upcomingUntil
        }
      },
      orderBy: [
        { dueDate: 'asc' },
        { id: 'asc' }
      ],
      take: 5,
      select: {
        id: true,
        name: true,
        status: true,
        priority: true,
        dueDate: true
      }
    }),

    tx.task.findMany({
      where: { ...tasks,
        status: {
          notIn: openStatuses()
        },
        dueDate: {
          gte: today,
          lt: upcomingUntil
        }
      },
      orderBy: [
        { dueDate: 'asc' },
        { id: 'asc' }
      ],
      take: 5,
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        project: {
          select: {
            id: true,
            name: true
          }
        }
      }
    })
  ])

  // Use the same authorized groups for charts and KPIs.
  function count(rows: { status: string; _count: { _all: number } }[], status?: string) {
    return rows.reduce((sum, row) =>
      !status || row.status === status ? sum + row._count._all : sum, 0)
  }
  const totalLeads = count(leadDistribution)
  const wonLeads = count(leadDistribution, 'WON')
  const lostLeads = count(leadDistribution, 'LOST')
  const totalClients = count(clientDistribution)
  const activeClients = count(clientDistribution, 'ACTIVE')
  const totalProjects = count(projectDistribution)
  const activeProjects = count(projectDistribution, 'IN_PROGRESS')
  const totalTasks = count(taskDistribution)
  const completedTasks = count(taskDistribution, 'COMPLETED')
  const cancelledTasks = count(taskDistribution, 'CANCELLED')

  const activeTaskScope = totalTasks - cancelledTasks

  const leadConversionRate = totalLeads > 0
    ? Math.round((wonLeads / totalLeads) * 100)
    : 0

  const taskCompletionRate = activeTaskScope > 0
    ? Math.round(
        (completedTasks / activeTaskScope) * 100
      )
    : 0

  return {
    generatedAt: now.toISOString(),

    kpis: {
      totalLeads,
      wonLeads,
      lostLeads,
      totalClients,
      activeClients,
      totalProjects,
      activeProjects,
      totalTasks,
      completedTasks,
      cancelledTasks,
      overdueTasks,
      leadConversionRate,
      taskCompletionRate,

      ...(financial ? {
        openPipelineValue: openPipeline._sum.value?.toString() ?? '0',
        wonLeadValue: wonPipeline._sum.value?.toString() ?? '0',
        totalProjectBudget: projectBudget._sum.budget?.toString() ?? '0'
      } : {})
    },

    distributions: {
      leads: leadDistribution.map(item => ({
        status: item.status,
        count: item._count._all
      })),

      clients: clientDistribution.map(item => ({
        status: item.status,
        count: item._count._all
      })),

      projects: projectDistribution.map(item => ({
        status: item.status,
        count: item._count._all
      })),

      tasks: taskDistribution.map(item => ({
        status: item.status,
        count: item._count._all
      }))
    },

    recent: {
      leads: recentLeads.map(record => redactFinancial(record, 'value', financial)),
      projects: recentProjects.map(record => redactFinancial(record, 'budget', financial)),
      tasks: recentTasks
    },

    upcoming: {
      projects: upcomingProjects,
      tasks: upcomingTasks
    }
  }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
}
