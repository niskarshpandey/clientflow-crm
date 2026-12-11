import { requestLog } from './config/observability'
import { auditRequestContext } from './modules/audit/audit.service'
import { errorHandler } from './middlewares/error.middleware'
import { env } from './config/env'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'

import healthRouter from './routes/health.routes'
import authRouter from './modules/auth/auth.routes'
import leadRouter from './modules/leads/lead.routes'
import clientRouter from './modules/clients/client.routes'
import projectRouter from './modules/projects/project.routes'
import taskRouter from './modules/tasks/task.routes'
import calendar from './modules/calendar/routes'
import notifications from './modules/notifications/routes'
import activityRouter from './modules/audit/activity.routes'
import dashboardRouter from './modules/dashboard/dashboard.routes'
import settingsRouter from './modules/settings/settings.routes'
import workspaceRouter from './modules/workspaces/workspace.routes'

const app = express()

app.disable('x-powered-by')
if (env.TRUSTED_PROXY_IP) app.set('trust proxy', env.TRUSTED_PROXY_IP)

app.use(helmet())
app.use(auditRequestContext)
app.use(requestLog)
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  next()
})

app.use(cors({
  origin: [env.CLIENT_URL],
  exposedHeaders: ['X-Request-Id', 'Retry-After']
}))

const apiLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.API_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please try again later.'
  }
})

const loginLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: {
    success: false,
    message: 'Too many login attempts. Try again later.'
  }
})

const registerLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.AUTH_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  message: {
    success: false,
    message: 'Too many registration attempts. Try again later.'
  }
})

app.use('/api/health', healthRouter)
app.use('/api', apiLimiter)

app.post('/api/auth/login', loginLimiter)
app.post('/api/auth/register', registerLimiter)

app.use(express.json({ limit: '100kb' }))

app.use('/api/auth', authRouter)
app.use('/api/leads', leadRouter)
app.use('/api/clients', clientRouter)
app.use('/api/projects', projectRouter)
app.use('/api/tasks', taskRouter)
app.use('/api/calendar', calendar)
app.use('/api/notifications', notifications)
app.use('/api/activity', activityRouter)
app.use('/api/dashboard', dashboardRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/workspaces', workspaceRouter)

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  })
})

app.use(errorHandler)

export default app
