import type { RequestHandler } from 'express'
import { isTest } from './env'

export function logEvent(event: string, fields: Record<string, string | number | boolean> = {}) {
  if (!isTest) console.log(JSON.stringify({ timestamp: new Date().toISOString(), event, ...fields }))
}

// Only log fixed route patterns. Paths, query strings, headers and bodies may contain secrets.
export const requestLog: RequestHandler = (req, res, next) => {
  const start = performance.now()
  res.once('finish', () => {
    if (req.path.startsWith('/api/health') && res.statusCode === 200) return
    logEvent('http_request', {
      id: String(res.getHeader('X-Request-Id')), method: req.method,
      route: typeof req.route?.path === 'string' ? req.route.path : 'unmatched',
      status: res.statusCode, elapsedMs: Math.round(performance.now() - start)
    })
  })
  next()
}
