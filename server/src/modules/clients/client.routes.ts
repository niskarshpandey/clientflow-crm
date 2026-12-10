import { requirePermission } from '../../middlewares/permission.middleware'
import { PERMISSIONS } from '../rbac/permissions'
﻿import { Router } from 'express'

import { authenticate } from '../../middlewares/auth.middleware'

import {
  createClient,
  getClients,
  getClientById,
  updateClient,
  deleteClient,
  convertLead
} from './client.controller'

import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'

const router = Router()

router.use(authenticate)
router.use(requireActiveWorkspace)

router.post('/', requirePermission(PERMISSIONS.CONTACTS_CREATE), createClient)
router.get('/', getClients)

router.post('/convert-lead', requirePermission(PERMISSIONS.CONTACTS_CONVERT), convertLead)

router.get('/:id', getClientById)
router.patch('/:id', updateClient)
router.delete('/:id', requirePermission(PERMISSIONS.CONTACTS_DELETE), deleteClient)

export default router
