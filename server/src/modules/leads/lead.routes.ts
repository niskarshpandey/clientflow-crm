import { requirePermission } from '../../middlewares/permission.middleware'
import { PERMISSIONS } from '../rbac/permissions'
﻿import { Router } from 'express'
import { authenticate } from '../../middlewares/auth.middleware'
import * as controller from './lead.controller'

import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'

const router = Router()

router.use(authenticate)
router.use(requireActiveWorkspace)

router.post('/', requirePermission(PERMISSIONS.CONTACTS_CREATE), controller.create)
router.get('/', controller.list)
router.get('/:id', controller.getOne)
router.patch('/:id', controller.update)
router.delete('/:id', requirePermission(PERMISSIONS.CONTACTS_DELETE), controller.remove)

export default router
