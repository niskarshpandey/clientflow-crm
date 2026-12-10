BEGIN;

CREATE TYPE "AuditEntity" AS ENUM ('Lead', 'Client', 'Project', 'Task', 'Workspace', 'WorkspaceMember', 'WorkspaceInvitation');
CREATE TYPE "AuditAction" AS ENUM ('CREATED', 'UPDATED', 'DELETED', 'STATUS_CHANGED', 'CONVERTED', 'ASSIGNMENTS_CHANGED', 'RENAMED', 'INVITED', 'CANCELLED', 'ACCEPTED', 'ROLE_CHANGED', 'REMOVED');

CREATE TABLE "AuditLog" (
  "id" UUID PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorUserId" TEXT NOT NULL,
  "actorRole" "WorkspaceRole" NOT NULL,
  "action" "AuditAction" NOT NULL,
  "entityType" "AuditEntity" NOT NULL,
  "entityId" TEXT NOT NULL,
  "entityLabel" VARCHAR(40) NOT NULL,
  "metadata" JSONB NOT NULL CHECK (jsonb_typeof("metadata") = 'object'),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "requestId" UUID,
  CHECK ("entityLabel" = "entityType"::text || ' ' || left("entityId", 8)),
  CHECK (
    ("entityType" IN ('Lead','Client','Project','Task') AND "action" IN ('CREATED','UPDATED','DELETED','STATUS_CHANGED')) OR
    ("entityType" = 'Lead' AND "action" = 'CONVERTED') OR
    ("entityType" IN ('Project','Task') AND "action" = 'ASSIGNMENTS_CHANGED') OR
    ("entityType" = 'Workspace' AND "action" IN ('CREATED','RENAMED')) OR
    ("entityType" = 'WorkspaceMember' AND "action" IN ('ROLE_CHANGED','REMOVED')) OR
    ("entityType" = 'WorkspaceInvitation' AND "action" IN ('INVITED','CANCELLED','ACCEPTED'))
  )
);

CREATE UNIQUE INDEX "AuditLog_request_event_key" ON "AuditLog" ("workspaceId","requestId","entityType","entityId","action");
CREATE INDEX "AuditLog_workspaceId_createdAt_id_idx" ON "AuditLog" ("workspaceId","createdAt","id");
CREATE INDEX "AuditLog_workspaceId_actorUserId_createdAt_idx" ON "AuditLog" ("workspaceId","actorUserId","createdAt");
CREATE INDEX "AuditLog_workspaceId_action_createdAt_idx" ON "AuditLog" ("workspaceId","action","createdAt");
CREATE INDEX "AuditLog_workspaceId_entityType_entityId_createdAt_idx" ON "AuditLog" ("workspaceId","entityType","entityId","createdAt");

-- Validate polymorphic references while both the actor and target still exist.
-- Removal events are inserted before deletion, inside the same transaction.
CREATE FUNCTION validate_audit_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_exists boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "WorkspaceMember" WHERE "workspaceId" = NEW."workspaceId"
      AND "userId" = NEW."actorUserId" AND role = NEW."actorRole"
  ) THEN
    RAISE EXCEPTION 'Invalid audit actor scope' USING ERRCODE = '23514';
  END IF;
  IF NEW."entityType" = 'Workspace' THEN
    target_exists := NEW."entityId" = NEW."workspaceId";
  ELSE
    -- AuditEntity limits the identifier to the declared resource tables.
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1 AND "workspaceId" = $2)', NEW."entityType")
      INTO target_exists USING NEW."entityId", NEW."workspaceId";
  END IF;
  IF NOT target_exists THEN
    RAISE EXCEPTION 'Invalid audit entity scope' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "AuditLog_validate_scope" BEFORE INSERT ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION validate_audit_scope();

COMMIT;
