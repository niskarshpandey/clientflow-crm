
import {
  listResourceAssignments,
  updateResourceAssignments
} from '../assignments/assignment.controller'

﻿import { Router } from 'express'

import { authenticate } from '../../middlewares/auth.middleware'

import {
  createTaskController,
  getTasksController,
  getTaskController,
  updateTaskController,
  deleteTaskController,
  getProjectTaskSummaryController
} from './task.controller'

import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'

const router = Router()

router.use(authenticate)
router.use(requireActiveWorkspace)

router.get(
  '/:id/assignments',
  listResourceAssignments('task')
)

router.put(
  '/:id/assignments',
  updateResourceAssignments('task')
)


router.post('/', createTaskController)

router.get('/', getTasksController)

router.get(
  '/project/:projectId/summary',
  getProjectTaskSummaryController
)

router.get('/:id', getTaskController)

router.patch('/:id', updateTaskController)

router.delete('/:id', deleteTaskController)

export default router
