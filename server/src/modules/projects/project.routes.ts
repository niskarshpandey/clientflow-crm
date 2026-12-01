import { Router } from 'express'

import { authenticate } from '../../middlewares/auth.middleware'

import {
  createProject,
  getProjects,
  getProjectById,
  updateProject,
  deleteProject
} from './project.controller'

import { requireActiveWorkspace } from '../../middlewares/workspace.middleware'

const router = Router()

router.use(authenticate)
router.use(requireActiveWorkspace)

router.post('/', createProject)

router.get('/', getProjects)

router.get('/:id', getProjectById)

router.patch('/:id', updateProject)

router.delete('/:id', deleteProject)

export default router
