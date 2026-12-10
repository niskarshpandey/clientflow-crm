import type { Prisma } from '../../generated/prisma/client'
import { resolveCrmAccess, CrmAccessError } from './crm-access'
import { hasPermission, PERMISSIONS } from './permissions'

export type ContactOperation =
  'read' | 'create' | 'update' | 'delete' | 'convert'

export async function resolveContactScope(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
  operation: ContactOperation
): Promise<{ workspaceId: string; ownerId?: string }> {

  if (operation !== 'read') {
    await tx.$queryRaw`
      SELECT id FROM "Workspace"
      WHERE id = ${workspaceId}
      FOR UPDATE
    `
  }

  const access = await resolveCrmAccess(
    tx, userId, workspaceId
  )

  const allowed = (permission: typeof PERMISSIONS[keyof typeof PERMISSIONS]) =>
    hasPermission(access.role, permission)

  const all = { workspaceId }
  const own = { workspaceId, ownerId: userId }

  switch (operation) {
    case 'read':
      if (allowed(PERMISSIONS.CONTACTS_READ_ALL)) return all
      if (allowed(PERMISSIONS.CONTACTS_READ_OWN)) return own
      break

    case 'create':
      if (allowed(PERMISSIONS.CONTACTS_CREATE)) return own
      break

    case 'update':
      if (allowed(PERMISSIONS.CONTACTS_UPDATE_ALL)) return all
      if (allowed(PERMISSIONS.CONTACTS_UPDATE_OWN)) return own
      break

    case 'delete':
      if (allowed(PERMISSIONS.CONTACTS_DELETE)) return all
      break

    case 'convert':
      if (!allowed(PERMISSIONS.CONTACTS_CONVERT)) break
      if (allowed(PERMISSIONS.CONTACTS_UPDATE_ALL)) return all
      if (allowed(PERMISSIONS.CONTACTS_UPDATE_OWN)) return own
      break
  }

  throw new CrmAccessError()
}
