BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- DropForeignKey
ALTER TABLE "Client" DROP CONSTRAINT "Client_leadId_fkey";

-- DropForeignKey
ALTER TABLE "Project" DROP CONSTRAINT "Project_clientId_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_projectId_ownerId_fkey";

-- AlterTable
ALTER TABLE "Lead" ALTER COLUMN "workspaceId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "leadWorkspaceId" TEXT,
ALTER COLUMN "workspaceId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "workspaceId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Task" ALTER COLUMN "workspaceId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Lead_id_workspaceId_key" ON "Lead"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_id_workspaceId_key" ON "Client"("id", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_leadId_leadWorkspaceId_key" ON "Client"("leadId", "leadWorkspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_id_workspaceId_key" ON "Project"("id", "workspaceId");

-- AddForeignKey

-- Preserve existing converted lead relationships
UPDATE "Client"
SET "leadWorkspaceId" = "workspaceId"
WHERE "leadId" IS NOT NULL;

-- Enforce consistent optional lead relationships
ALTER TABLE "Client"
ADD CONSTRAINT "Client_lead_workspace_consistency_check"
CHECK (
  ("leadId" IS NULL AND "leadWorkspaceId" IS NULL)
  OR
  (
    "leadId" IS NOT NULL
    AND "leadWorkspaceId" IS NOT NULL
    AND "leadWorkspaceId" = "workspaceId"
  )
);

ALTER TABLE "Client" ADD CONSTRAINT "Client_leadId_leadWorkspaceId_fkey" FOREIGN KEY ("leadId", "leadWorkspaceId") REFERENCES "Lead"("id", "workspaceId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_workspaceId_fkey" FOREIGN KEY ("clientId", "workspaceId") REFERENCES "Client"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_projectId_workspaceId_fkey" FOREIGN KEY ("projectId", "workspaceId") REFERENCES "Project"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;


COMMIT;
