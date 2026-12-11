# Workspace notifications

Apply 20261212090000_workspace_notifications before deploying the server. Grant the runtime role SELECT, INSERT and UPDATE on Notification and NotificationPreference. PostgreSQL cleans these rows on membership deletion, and cleans related alerts on resource deletion. Rejoining creates a new inbox. No additional environment variables or outbound services are required.

Use the authenticated workspace header with GET /api/notifications (page, limit 1–50, unread=true or false), GET /unread-count, PATCH /:id/read with optional read boolean, PATCH /read-all, and GET or PUT /preferences under that prefix. PUT replaces assignments, updates, deadlines and team booleans. Preferences affect future optional events. Role changes remain mandatory. Preferences never change audit behavior.

Only assignees receive CRM alerts. The actor is excluded. Removal produces no resource alert because lost access must hide the target. Assignment revision or audit ID plus recipient membership deduplicates delivery in the mutation transaction. An alert contains only a type, priority, timestamps and authorized IDs. The current permission scope applies to reads, counts and writes. Team notices about invitations, removal and renaming go to other administrators. The header polls while visible every 45 seconds and rechecks on focus.
