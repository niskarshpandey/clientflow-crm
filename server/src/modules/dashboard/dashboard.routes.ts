import { Router } from 'express'

import {
  authenticate
} from '../../middlewares/auth.middleware'

import {
  getDashboardOverviewController
} from './dashboard.controller'

import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'

const router = Router()

router.use(authenticate)
router.use(requireActiveWorkspace)

router.get(
  '/overview',
  getDashboardOverviewController
)

export default router
