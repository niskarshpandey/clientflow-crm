import { z } from 'zod'

export const smtpSchema = z.object({
  SMTP_HOST: z.string().trim().regex(/^[a-zA-Z0-9.-]+$/),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  SMTP_USER: z.string().trim().min(1),
  SMTP_PASSWORD: z.string().min(1),
  SMTP_FROM: z.email()
})

export const reminderSettings = {
  REMINDER_AHEAD_DAYS: z.coerce.number().int().min(0).max(30).default(2),
  REMINDER_OVERDUE_DAYS: z.coerce.number().int().min(1).max(30).default(1),
  REMINDER_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15)
}

export function validDatabase(value: string, production: boolean) {
  try {
    const url = new URL(value)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        !url.username || !url.password || !/^\/[\w.-]+$/.test(url.pathname) || url.hash) return false
    if (!production) return true
    const options = [...url.searchParams.keys()]
    return url.pathname !== '/clientflow_test_db' && !/REPLACE|PASSWORD/i.test(url.password) &&
      url.searchParams.get('sslmode') === 'verify-full' &&
      options.every(key => ['schema','sslmode'].includes(key) && url.searchParams.getAll(key).length === 1) &&
      (url.searchParams.get('schema') ?? 'public') === 'public'
  } catch { return false }
}
