import { Router } from 'express'
import { authenticate } from '../../middlewares/auth.middleware'
import * as controller from './lead.controller'

import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'

const router = Router()

router.use(authenticate)
router.use(requireActiveWorkspace)

router.post('/', controller.create)
router.get('/', controller.list)
router.get('/:id', controller.getOne)
router.patch('/:id', controller.update)
router.delete('/:id', controller.remove)

export default router
