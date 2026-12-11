import { setTimeout as delay } from 'node:timers/promises'
import { heartbeat } from './heartbeat'
import { logEvent } from '../../config/observability'
import { env as config, isTest } from '../../config/env'
import { prisma } from '../../config/prisma'
import { scanWorkspace } from './reminders'

if (isTest) throw new Error('Automatic reminder worker is disabled in tests')
const stop = new AbortController()
const stopping = () => stop.signal.aborted
process.once('SIGTERM', () => stop.abort())
process.once('SIGINT', () => stop.abort())

async function sweep() {
  let failures = 0
  let after = ''
  while (!stopping()) {
    const spaces = await prisma.workspace.findMany({
      where: { id: { gt: after } }, orderBy: { id: 'asc' }, take: 50, select: { id: true }
    })
    for (const space of spaces) {
      if (stopping()) return
      try {
        await scanWorkspace(space.id, new Date(), {
          ahead: config.REMINDER_AHEAD_DAYS, overdue: config.REMINDER_OVERDUE_DAYS
        }, stopping)
      } catch { failures++ }
      after = space.id
    }
    if (spaces.length < 50) return failures
  }
}

async function run() {
  while (!stopping()) {
    try {
      const failures = await sweep()
      if (stopping()) break
      if (failures === 0) heartbeat()
      logEvent('reminder_sweep', { failures: failures ?? 0 })
    } catch { logEvent('reminder_scan_failed') }
    await delay(config.REMINDER_INTERVAL_MINUTES * 60000, undefined, { signal: stop.signal })
      .catch(error => { if (!stopping()) throw error })
  }
}
run().catch(() => {
  logEvent('reminder_worker_failed')
  process.exitCode = 1
}).finally(() => prisma.$disconnect())
