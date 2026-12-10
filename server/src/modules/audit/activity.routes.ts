import { Router } from 'express'
import { authenticate } from '../../middlewares/auth.middleware'
import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'
import { CrmAccessError } from '../rbac/crm-access'
import { history, historyQuery } from './activity.service'

const router = Router()
router.get('/', authenticate, requireActiveWorkspace, async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  const query = historyQuery.safeParse(req.query)
  if (!query.success) {
    res.status(400).json({ success: false, message: 'Invalid activity filters or pagination.' })
    return
  }
  try {
    const data = await history(res.locals.userId, res.locals.workspaceId, query.data)
    res.json({ success: true, data })
  } catch (error) {
    if (error instanceof CrmAccessError) {
      res.status(403).json({ success: false, message: 'Activity access denied.' })
      return
    }
    next(error)
  }
})
export default router
