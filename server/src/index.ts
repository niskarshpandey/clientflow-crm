import { env, isTest } from './config/env'
import { logEvent } from './config/observability'
import { prisma } from './config/prisma'
import { drain, closeProbe } from './routes/health.routes'
import app from './app'

const server = app.listen(env.PORT, isTest ? 'localhost' : '0.0.0.0', () => logEvent('api_ready'))
server.requestTimeout = 30000
server.headersTimeout = 15000

let closing = false
function shutdown() {
  if (closing) return
  closing = true
  drain()
  logEvent('api_draining')
  const deadline = setTimeout(() => process.exit(1), 25000)
  deadline.unref()
  server.close(async error => {
    const results = await Promise.allSettled([prisma.$disconnect(), closeProbe()])
    const failed = Boolean(error) || results.some(result => result.status === 'rejected')
    logEvent('api_stopped', { failed })
    process.exitCode = failed ? 1 : 0
  })
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
