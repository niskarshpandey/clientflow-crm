import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { isTest } from '../../config/env'
import { prisma } from '../../config/prisma'
import { scanWorkspace } from './reminders'

if (isTest) throw new Error('Automatic reminder worker is disabled in tests')
const config = z.object({
  REMINDER_AHEAD_DAYS: z.coerce.number().int().min(0).max(30).default(2),
  REMINDER_OVERDUE_DAYS: z.coerce.number().int().min(1).max(30).default(1),
  REMINDER_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15)
}).parse(process.env)
const stop = new AbortController()
const stopping = () => stop.signal.aborted
process.once('SIGTERM', () => stop.abort())
process.once('SIGINT', () => stop.abort())

async function sweep() {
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
      } catch { console.error('Reminder batch failed. Retrying on the next sweep.') }
      after = space.id
    }
    if (spaces.length < 50) return
  }
}

async function run() {
  while (!stopping()) {
    try { await sweep() }
    catch { console.error('Reminder scan unavailable. Retrying on the next sweep.') }
    await delay(config.REMINDER_INTERVAL_MINUTES * 60000, undefined, { signal: stop.signal })
      .catch(error => { if (!stopping()) throw error })
  }
}
run().catch(() => {
  console.error('Reminder worker stopped unexpectedly.')
  process.exitCode = 1
}).finally(() => prisma.$disconnect())
