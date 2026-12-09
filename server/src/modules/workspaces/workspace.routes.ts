import { Router } from 'express'
import { authenticate } from '../../middlewares/auth.middleware'

import {
  requireWorkspaceMembership,
  requireActiveWorkspace
} from '../../middlewares/workspace.middleware'

import { requirePermission } from '../../middlewares/permission.middleware'
import { PERMISSIONS } from '../rbac/permissions'

import * as controller from './workspace.controller'
import * as teamController from './team.controller'
import * as membershipController from './membership.controller'
import * as invitationController from './invitation.controller'
import { sendInvitation } from './invitation-delivery.controller'
import { confirmInvitation } from './invitation-acceptance.controller'
import { invitationAcceptanceLimiter } from '../../middlewares/invitation-acceptance-rate-limit.middleware'
import {
  requireInvitationRateLimitContext,
  invitationUserLimiter,
  invitationWorkspaceLimiter
} from '../../middlewares/invitation-rate-limit.middleware'

const router = Router()

router.use(authenticate)

router.post(
  '/invitations/accept',
  invitationAcceptanceLimiter,
  confirmInvitation
)

router.get('/', controller.list)

router.post('/', controller.create)

router.get(
  '/active',
  requireActiveWorkspace,
  requirePermission(PERMISSIONS.WORKSPACE_READ),
  controller.getOne
)

router.get(
  '/:id',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.WORKSPACE_READ),
  controller.getOne
)

router.patch(
  '/:id',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.WORKSPACE_UPDATE),
  teamController.rename
)

router.get(
  '/:id/members',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_READ),
  teamController.listMembers
)

router.patch(
  '/:id/members/:memberId/role',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_UPDATE_ROLE),
  membershipController.updateRole
)

router.delete(
  '/:id/members/:memberId',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_REMOVE),
  membershipController.removeMember
)

router.post(
  '/:id/invitations',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_INVITE),
  requireInvitationRateLimitContext,
  invitationUserLimiter,
  invitationWorkspaceLimiter,
  invitationController.createInvitation
)

router.post(
  '/:id/invitations/email',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_INVITE),
  requireInvitationRateLimitContext,
  invitationUserLimiter,
  invitationWorkspaceLimiter,
  sendInvitation
)

router.get(
  '/:id/invitations',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_INVITE),
  invitationController.listInvitations
)

router.delete(
  '/:id/invitations/:invitationId',
  requireWorkspaceMembership,
  requirePermission(PERMISSIONS.MEMBERS_INVITE),
  invitationController.cancelInvitation
)

export default router
