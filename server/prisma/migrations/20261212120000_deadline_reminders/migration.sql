BEGIN;
ALTER TYPE "NotificationType" ADD VALUE 'TASK_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'PROJECT_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'TASK_OVERDUE';
ALTER TYPE "NotificationType" ADD VALUE 'PROJECT_OVERDUE';

-- Widen the target check atomically, retaining every existing target rule.
-- Compare as text until PostgreSQL commits the new enum values.
ALTER TABLE "Notification" ADD COLUMN "reminderDay" DATE,
  ADD CONSTRAINT notification_deadline_target CHECK (
    ("projectId" IS NOT NULL) = ("type"::text IN ('PROJECT_ASSIGNED','PROJECT_STATUS','PROJECT_DUE','PROJECT_OVERDUE'))
    AND ("taskId" IS NOT NULL) = ("type"::text IN ('TASK_ASSIGNED','TASK_STATUS','TASK_DUE','TASK_OVERDUE'))
    AND ("reminderDay" IS NOT NULL) = ("type"::text IN ('TASK_DUE','TASK_OVERDUE','PROJECT_DUE','PROJECT_OVERDUE'))
  );
ALTER TABLE "Notification" DROP CONSTRAINT notification_target;
ALTER TABLE "Notification" RENAME CONSTRAINT notification_deadline_target TO notification_target;
COMMIT;
