# Calendar and deadline operations

## Calendar API

GET /api/calendar requires authentication and the active workspace header. Supply start and end as inclusive UTC dates in YYYY-MM-DD format, at most 42 days apart counting both endpoints. Optional filters are kind (task or project), status, priority, assigned=me and period (overdue, today or upcoming). Upcoming starts tomorrow. The dashboard combines today with the next seven UTC dates. Completed and cancelled items only appear outside active period filters.

The API returns data.today, data.items and data.truncated. Items include kind, ID, title, UTC dueDate, day, group, status and priority. The first 500 matching deadlines are ordered by due date and ID. Narrow a busy range using filters or a shorter interval. Detail links use existing authorized project and task reads. Dates are compared as UTC calendar days, including when an input contains a timezone offset.

## Deployment

Apply 20261212090000_workspace_notifications first, then 20261212120000_deadline_reminders with a migration owner. The latter adds notification types and a nullable UTC date and widens the target check under the same transaction, validating the new check before retiring the old one. Schedule the table lock and validation on large inboxes. No CRM records are backfilled. Deploy both application builds before enabling scans.

The API needs DELETE on Notification to invalidate derived reminders after rescheduling, completion or cancellation, in addition to the permissions in NOTIFICATIONS.md. The worker needs SELECT on Workspace, WorkspaceMember, Task, Project, both assignment tables and NotificationPreference, INSERT on Notification, and permission for SELECT FOR UPDATE on Workspace. Retain the separate audit protections. Restrict database login and migration credentials to their intended roles.

## Running and recovery

From server, build and run npm run reminders as a separately supervised process with the server environment. It is opt-in and independent of API startup. Test mode refuses the continuous loop. It sends in-app alerts only. Optional integer settings:

- REMINDER_AHEAD_DAYS defaults to 2 (0–30), including today through the configured horizon.
- REMINDER_OVERDUE_DAYS defaults to 1 (1–30), the first overdue day eligible for an alert.
- REMINDER_INTERVAL_MINUTES defaults to 15 (1–1440), measured from completion of a sweep.

A sweep starts immediately and visits workspaces in batches of 50. Each transaction locks one workspace and reads at most 25 open resources before resolving active assignees and current ADMIN owners who allow deadline alerts. Current CRM authorization still applies at inbox read time. Past upcoming alerts disappear at UTC midnight after the due date. One upcoming and one overdue alert per recipient, resource and due day are possible. Preference changes govern future delivery.

Concurrent processes serialize through existing workspace locks. PostgreSQL enforces unique membership and event keys across restarts. A failed page rolls back and the next sweep revisits that workspace from the beginning. Restart the process after resolving repeated database errors. A missed upcoming window produces the current eligible phase on recovery. SIGTERM and SIGINT allow the active transaction to finish before disconnecting. Monitor the supervisor and failure messages. No background loop runs in the API.
