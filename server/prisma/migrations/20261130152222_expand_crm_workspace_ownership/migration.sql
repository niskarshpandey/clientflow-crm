BEGIN;



SET LOCAL lock_timeout = '10s';

SET LOCAL statement_timeout = '120s';



-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "workspaceId" TEXT;

-- CreateIndex
CREATE INDEX "Lead_workspaceId_idx" ON "Lead"("workspaceId");

-- CreateIndex
CREATE INDEX "Lead_workspaceId_status_idx" ON "Lead"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Lead_workspaceId_createdAt_idx" ON "Lead"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "Client_workspaceId_idx" ON "Client"("workspaceId");

-- CreateIndex
CREATE INDEX "Client_workspaceId_status_idx" ON "Client"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Client_workspaceId_createdAt_idx" ON "Client"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "Project_workspaceId_idx" ON "Project"("workspaceId");

-- CreateIndex
CREATE INDEX "Project_workspaceId_status_idx" ON "Project"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Project_workspaceId_createdAt_idx" ON "Project"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "Project_workspaceId_priority_idx" ON "Project"("workspaceId", "priority");

-- CreateIndex
CREATE INDEX "Project_workspaceId_dueDate_idx" ON "Project"("workspaceId", "dueDate");

-- CreateIndex
CREATE INDEX "Project_clientId_workspaceId_idx" ON "Project"("clientId", "workspaceId");

-- CreateIndex
CREATE INDEX "Task_workspaceId_idx" ON "Task"("workspaceId");

-- CreateIndex
CREATE INDEX "Task_workspaceId_status_idx" ON "Task"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Task_workspaceId_createdAt_idx" ON "Task"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "Task_workspaceId_priority_idx" ON "Task"("workspaceId", "priority");

-- CreateIndex
CREATE INDEX "Task_workspaceId_dueDate_idx" ON "Task"("workspaceId", "dueDate");

-- CreateIndex
CREATE INDEX "Task_projectId_workspaceId_idx" ON "Task"("projectId", "workspaceId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Backfill existing CRM records into personal workspaces.

UPDATE "Lead" AS r
SET "workspaceId" = w.id
FROM "Workspace" AS w
JOIN "WorkspaceMember" AS wm
  ON wm."workspaceId" = w.id
WHERE w.slug = 'personal-' || r."ownerId"
  AND wm."userId" = r."ownerId"
  AND wm.role = 'ADMIN'
  AND r."workspaceId" IS NULL;

UPDATE "Client" AS r
SET "workspaceId" = w.id
FROM "Workspace" AS w
JOIN "WorkspaceMember" AS wm
  ON wm."workspaceId" = w.id
WHERE w.slug = 'personal-' || r."ownerId"
  AND wm."userId" = r."ownerId"
  AND wm.role = 'ADMIN'
  AND r."workspaceId" IS NULL;

UPDATE "Project" AS r
SET "workspaceId" = w.id
FROM "Workspace" AS w
JOIN "WorkspaceMember" AS wm
  ON wm."workspaceId" = w.id
WHERE w.slug = 'personal-' || r."ownerId"
  AND wm."userId" = r."ownerId"
  AND wm.role = 'ADMIN'
  AND r."workspaceId" IS NULL;

UPDATE "Task" AS r
SET "workspaceId" = w.id
FROM "Workspace" AS w
JOIN "WorkspaceMember" AS wm
  ON wm."workspaceId" = w.id
WHERE w.slug = 'personal-' || r."ownerId"
  AND wm."userId" = r."ownerId"
  AND wm.role = 'ADMIN'
  AND r."workspaceId" IS NULL;

-- Abort the entire migration if any mapping is missing.
DO $$
BEGIN

  IF EXISTS (
    SELECT 1
    FROM "Lead"
    WHERE "workspaceId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Lead workspace backfill failed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Client"
    WHERE "workspaceId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Client workspace backfill failed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Project"
    WHERE "workspaceId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Project workspace backfill failed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Task"
    WHERE "workspaceId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Task workspace backfill failed';
  END IF;


  IF EXISTS (
    SELECT 1
    FROM "Client" c
    JOIN "Lead" l ON l.id = c."leadId"
    WHERE c."workspaceId" IS DISTINCT FROM l."workspaceId"
  ) THEN
    RAISE EXCEPTION 'Client-Lead workspace mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Project" p
    JOIN "Client" c ON c.id = p."clientId"
    WHERE p."workspaceId" IS DISTINCT FROM c."workspaceId"
  ) THEN
    RAISE EXCEPTION 'Project-Client workspace mismatch';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Task" t
    JOIN "Project" p ON p.id = t."projectId"
    WHERE t."workspaceId" IS DISTINCT FROM p."workspaceId"
  ) THEN
    RAISE EXCEPTION 'Task-Project workspace mismatch';
  END IF;
END $$;



COMMIT;

