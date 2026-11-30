import { Router } from 'express'
import { authenticate } from '../../middlewares/auth.middleware'

import {
  requireWorkspaceMembership,
  requireActiveWorkspace
} from '../../middlewares/workspace.middleware'

import * as controller from './workspace.controller'

const router = Router()

router.use(authenticate)

router.get('/', controller.list)

router.post('/', controller.create)

router.get(
  '/active',
  requireActiveWorkspace,
  controller.getOne
)

router.get(
  '/:id',
  requireWorkspaceMembership,
  controller.getOne
)

export default router
