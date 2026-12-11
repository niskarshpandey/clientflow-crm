\set ON_ERROR_STOP on
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, clientflow_app;
GRANT USAGE ON SCHEMA public TO clientflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "Lead", "Client", "Task", "Project", "WorkspaceMember", "EmailVerificationToken",
  "ProjectAssignment", "TaskAssignment", "Notification" TO clientflow_app;
GRANT SELECT, INSERT, UPDATE ON "User", "Workspace", "BusinessProfile", "WorkspaceInvitation",
  "ProjectAssignmentVersion", "TaskAssignmentVersion", "NotificationPreference" TO clientflow_app;
REVOKE ALL ON "AuditLog" FROM PUBLIC, clientflow_app;
GRANT SELECT, INSERT ON "AuditLog" TO clientflow_app;
GRANT USAGE ON SEQUENCE "AuditLog_position_seq" TO clientflow_app;
COMMIT;
