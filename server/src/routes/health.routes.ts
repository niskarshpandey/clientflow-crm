import { Router } from 'express'
import { Pool } from 'pg'
import { env, isTest } from '../config/env'
import { logEvent } from '../config/observability'

const router = Router()
const pool = new Pool({
  connectionString: env.DATABASE_URL, max: 1,
  connectionTimeoutMillis: 1200, statement_timeout: 1000, query_timeout: 1500
})
pool.on('error', () => logEvent('readiness_connection_error'))
let draining = false
let pending: Promise<boolean> | undefined

export function drain() { draining = true }
export function closeProbe() { return pool.end() }

router.get('/', (_req, res) => {
  res.json({ success: true, ...(isTest && { environment: 'test' }) })
})
router.get('/live', (_req, res) => { res.json({ success: true }) })
router.get('/ready', async (_req, res) => {
  if (!draining && !pending) {
    pending = pool.query('SELECT 1 FROM "Workspace" LIMIT 0')
      .then(() => true, () => false).finally(() => { pending = undefined })
  }
  const success = !draining && await pending === true && !draining
  res.status(success ? 200 : 503).json({ success })
})
export default router
