import { statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { env } from '../../config/env'

const file = join(tmpdir(), 'clientflow-reminders.heartbeat')
export function heartbeat() {
  writeFileSync(file, 'ok', { mode: 0o600 })
}

if (require.main === module) {
  try {
    const age = Date.now() - statSync(file).mtimeMs
    if (age > (env.REMINDER_INTERVAL_MINUTES + 5) * 60000) process.exitCode = 1
  } catch { process.exitCode = 1 }
}
