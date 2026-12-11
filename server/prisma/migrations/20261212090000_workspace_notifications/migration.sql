BEGIN;
-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('PROJECT_ASSIGNED', 'TASK_ASSIGNED', 'PROJECT_STATUS', 'TASK_STATUS', 'INVITATION_ACCEPTED', 'ROLE_CHANGED', 'MEMBER_REMOVED', 'WORKSPACE_RENAMED');

-- CreateEnum
CREATE TYPE "NotificationPriority" AS ENUM ('NORMAL', 'HIGH');

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "priority" "NotificationPriority" NOT NULL DEFAULT 'NORMAL',
    "projectId" TEXT,
    "taskId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),
    "eventKey" VARCHAR(160) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "memberId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "assignments" BOOLEAN NOT NULL DEFAULT true,
    "updates" BOOLEAN NOT NULL DEFAULT true,
    "deadlines" BOOLEAN NOT NULL DEFAULT true,
    "team" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("memberId")
);

-- CreateIndex
CREATE INDEX "Notification_workspaceId_memberId_createdAt_id_idx" ON "Notification"("workspaceId", "memberId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Notification_workspaceId_memberId_readAt_idx" ON "Notification"("workspaceId", "memberId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_projectId_workspaceId_idx" ON "Notification"("projectId", "workspaceId");

-- CreateIndex
CREATE INDEX "Notification_taskId_workspaceId_idx" ON "Notification"("taskId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_memberId_eventKey_key" ON "Notification"("memberId", "eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_memberId_workspaceId_key" ON "NotificationPreference"("memberId", "workspaceId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_memberId_workspaceId_fkey" FOREIGN KEY ("memberId", "workspaceId") REFERENCES "WorkspaceMember"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_projectId_workspaceId_fkey" FOREIGN KEY ("projectId", "workspaceId") REFERENCES "Project"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_taskId_workspaceId_fkey" FOREIGN KEY ("taskId", "workspaceId") REFERENCES "Task"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_memberId_workspaceId_fkey" FOREIGN KEY ("memberId", "workspaceId") REFERENCES "WorkspaceMember"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "Notification" ADD CONSTRAINT notification_target CHECK (
  ("projectId" IS NOT NULL) = ("type" IN ('PROJECT_ASSIGNED','PROJECT_STATUS'))
  AND ("taskId" IS NOT NULL) = ("type" IN ('TASK_ASSIGNED','TASK_STATUS'))
);
COMMIT;
