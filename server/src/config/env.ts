import { isIP } from 'node:net'
import { reminderSettings, smtpSchema, validDatabase } from './operations'
import { assertTestDatabase } from './test-database'
import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  ...reminderSettings,
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  TRUSTED_PROXY_IP: z.string().default('').refine(ip => !ip || Boolean(isIP(ip))),
  NODE_ENV: z.enum([
    'development',
    'test',
    'production'
  ]).default('development'),

  PORT: z.coerce.number()
    .int()
    .min(1)
    .max(65535)
    .default(5000),

  DATABASE_URL: z.string()
    .min(1)
    .refine(value =>
      value.startsWith('postgresql://') ||
      value.startsWith('postgres://'),
      'A PostgreSQL connection URL is required'
    ),

  JWT_SECRET: z.string().min(32),

  CLIENT_URL: z.string()
    .url()
    .default('http://localhost:5173'),

  API_RATE_LIMIT: z.coerce.number()
    .int()
    .min(1)
    .max(10000)
    .default(200),

  AUTH_RATE_LIMIT: z.coerce.number()
    .int()
    .min(1)
    .max(100)
    .default(10),

  RATE_LIMIT_WINDOW_MS: z.coerce.number()
    .int()
    .min(1000)
    .max(3600000)
    .default(900000),
}).superRefine((config, ctx) => {
  if (!validDatabase(config.DATABASE_URL, config.NODE_ENV === 'production')) {
    ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'Invalid connection settings' })
  }
  let clientUrl: URL

  try {
    clientUrl = new URL(config.CLIENT_URL)
  } catch {
    ctx.addIssue({
      code: 'custom',
      path: ['CLIENT_URL'],
      message: 'Invalid frontend URL',
    })

    return
  }

  if (
    !['http:', 'https:'].includes(clientUrl.protocol) ||
    clientUrl.username ||
    clientUrl.password ||
    clientUrl.pathname !== '/' ||
    clientUrl.search ||
    clientUrl.hash
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['CLIENT_URL'],
      message: 'CLIENT_URL must be an HTTP or HTTPS origin',
    })
  }

  if (config.NODE_ENV === 'production') {
    if (clientUrl.protocol !== 'https:') {
      ctx.addIssue({
        code: 'custom',
        path: ['CLIENT_URL'],
        message: 'Production requires HTTPS',
      })
    }

    if (!smtpSchema.safeParse(process.env).success) {
      ctx.addIssue({ code: 'custom', path: ['SMTP'], message: 'Complete SMTP settings required' })
    }
    if (config.JWT_SECRET.length < 64 || /REPLACE|CHANGE_ME/i.test(config.JWT_SECRET) ||
        new Set(config.JWT_SECRET).size < 12) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'Production requires a longer JWT secret',
      })
    }
  }
})

const result = envSchema.safeParse(process.env)

if (!result.success) {
  const fields = result.error.issues
    .map(issue => issue.path.join('.'))
    .join(', ')

  throw new Error(
    `Invalid environment configuration: ${fields}`
  )
}

if (result.data.NODE_ENV === 'test') {
  assertTestDatabase(result.data.DATABASE_URL)
}

export const env = Object.freeze({
  ...result.data,
  CLIENT_URL: new URL(result.data.CLIENT_URL).origin,
})

export const isProduction =
  env.NODE_ENV === 'production'

export const isTest =
  env.NODE_ENV === 'test'
