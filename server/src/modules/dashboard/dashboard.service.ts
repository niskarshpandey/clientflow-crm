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

  const today = new Date(now)

  today.setUTCHours(0, 0, 0, 0)

  const upcomingUntil = new Date(today)

  upcomingUntil.setUTCDate(
    upcomingUntil.getUTCDate() + 8
  )

  const [
    totalLeads,
    wonLeads,
    lostLeads,
    totalClients,
    activeClients,
    totalProjects,
    activeProjects,
    totalTasks,
    completedTasks,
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
    tx.lead.count({
      where: { ...contacts }
    }),

    tx.lead.count({
      where: { ...contacts,
        status: 'WON'
      }
    }),

    tx.lead.count({
      where: { ...contacts,
        status: 'LOST'
      }
    }),

    tx.client.count({
      where: { ...contacts }
    }),

    tx.client.count({
      where: { ...contacts,
        status: 'ACTIVE'
      }
    }),

    tx.project.count({
      where: { ...projects }
    }),

    tx.project.count({
      where: { ...projects,
        status: 'IN_PROGRESS'
      }
    }),

    tx.task.count({
      where: { ...tasks }
    }),

    tx.task.count({
      where: { ...tasks,
        status: 'COMPLETED'
      }
    }),

    tx.task.count({
      where: { ...tasks,
        dueDate: {
          lt: today
        },
        status: {
          notIn: ['COMPLETED', 'CANCELLED']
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
          notIn: ['COMPLETED', 'CANCELLED']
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
          notIn: ['COMPLETED', 'CANCELLED']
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

  const cancelledTasks =
    taskDistribution.find(
      item => item.status === 'CANCELLED'
    )?._count._all ?? 0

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
