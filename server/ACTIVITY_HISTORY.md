# Workspace activity history

Authenticated clients read `GET /api/activity` using the active workspace header. Optional filters are `action`, `entity`, `actor` (ADMIN only), inclusive UTC calendar dates `start` and `end`, and `search` (resource UUID or its first 4–8 hex digits). Page sizes range from 1 to 50 and default to 20. Pass the returned visible event UUID as `snapshot` for subsequent pages. Refresh from page one after changing filters. The response contains items, the authorized total, page, limit and snapshot. Dates sort newest first with event UUID as the tie-breaker.

The snapshot excludes subsequent inserts. Each request reevaluates current access, so permission changes can shrink a session or invalidate its anchor. Historical IDs survive resource deletion and employee removal. ADMIN can inspect these events. Other roles see only their own eligible activity on resources they can currently access. The UI never resolves historical IDs against contact or account profiles.

## Operations

Deploy the audit-log migration followed by the activity-history migration before starting the new application. The second adds an insertion ordinal and indexes to the audit table. Schedule its table lock and index build appropriately on populated installations. Existing CRM records are not rewritten. Audit writers for an existing workspace must keep its row locked through commit so the ordinal remains a valid pagination boundary.

Workspace deletion is restricted while audit rows reference it. Application endpoints provide no write or purge access to audit history. Production database triggers reject updates, deletes and truncation. Use a non-owner application role with only SELECT/INSERT on the audit table and the necessary sequence usage. Reserve ownership and trigger/DDL permissions for a separate migration role. Keep the database backups under the same access and retention controls as the source. Any future retention or workspace erasure policy requires a separately authorized administrator procedure.

Only the dedicated test database installs a role-scoped delete exception for tracked fixture cleanup. There is no request flag, application configuration switch or production cleanup endpoint.
