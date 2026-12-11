# ClientFlow production deployment

## Launch boundary

The release builds a static React site, an Express API, a separately supervised reminder worker and a migration image. PostgreSQL may be managed separately. The Compose project is for isolated local staging. GitHub Actions verifies pushes to main and pull requests with ephemeral credentials and read-only repository access. It has no deployment job.

For an initial small team, start with 2 vCPU and 4 GiB RAM for the web/API/worker host and a separate 2 vCPU, 4 GiB PostgreSQL instance with 20–40 GiB encrypted storage and automated backups. These are planning estimates. Measure API latency, database connections, disk growth, audit volume and reminder sweep time under representative load. Set recovery point and recovery time targets with the business before launch.

## Build and networking

1. Check out a verified commit, use Node 24 and npm ci in server and client, then npm run build in both. The server build generates Prisma. Run npm run lint in client. Build Docker targets api, worker and migrate from server/Dockerfile and the static image from client/Dockerfile using the corresponding directories as build contexts. Record image digests for rollback.
2. Point your domain at a TLS terminator with certificate renewal, HTTPS redirects and HSTS after HTTPS validation. Expose only HTTPS and the redirect listener. Keep PostgreSQL, the API and worker on private networks. Block direct access around the proxy. Do not log query strings, headers, tokens or request bodies at the edge.
3. The web image serves the SPA and proxies /api to api:5000 via Docker DNS. Configure the equivalent internal upstream and resolver on other platforms. The shipped proxy overwrites forwarding headers. To preserve client IPs behind another load balancer, configure Nginx real_ip with only that balancer's addresses, then configure TRUSTED_PROXY_IP on the API with the exact final proxy address. Validate distinct client IP rate limits and rejection of spoofed forwarding headers. An unset value shares the proxy's IP quota. Keep a single API instance until shared edge throttling is configured because Express counters are process-local.
4. The static build uses /api by default. Keep this same-origin setup with the supplied CSP. For a separate API origin use a reviewed HTTPS VITE_API_URL ending in /api at build time and update connect-src explicitly. The inline style allowance supports chart widths. Inline JavaScript is disallowed. Never place secrets in VITE variables.
5. Run application images as their supplied non-root users. Use a writable private tmpfs at /tmp for the worker heartbeat. Allow at least 35 seconds for termination. Configure restart on failure and external health supervision. Keep previous static assets available while existing browser sessions may load lazy routes.

## Configuration

Inject runtime values from a secrets manager. Keep development .env and isolated .env.test files outside images. Production API and worker startup validate the server configuration. Use dedicated credentials per environment.

- NODE_ENV=production, PORT=5000, CLIENT_URL equal to the exact HTTPS frontend origin without path, query or fragment.
- DATABASE_URL uses a PostgreSQL URL with URL-encoded credentials, a database name, sslmode=verify-full and optional schema=public. Install the trusted CA in the runtime, with NODE_EXTRA_CA_CERTS as needed. Check certificate hostname verification. DB_POOL_SIZE defaults to 10 per process. Reserve capacity for one readiness connection per API and operational users.
- Use a random JWT_SECRET with at least 64 characters, for example 48 random bytes encoded as hex. The API uses HS256, a fixed audience and issuer, one-hour expiry and server-side token versions. Coordinate rotation across instances and expect users to sign in again.
- Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM with an authenticated sender. Port 465 uses implicit TLS, other ports require STARTTLS. Configure SPF, DKIM and DMARC. Validate delivery and invitation and verification links with controlled mailboxes before opening registration.
- Review API_RATE_LIMIT (200), AUTH_RATE_LIMIT (10) and RATE_LIMIT_WINDOW_MS (900000). Account for polling and users sharing a network. Sensitive endpoints also use their existing account and workspace limits.
- Run npm run reminders or the worker image separately. REMINDER_AHEAD_DAYS=2, REMINDER_OVERDUE_DAYS=1 and REMINDER_INTERVAL_MINUTES=15 are defaults. Times are UTC. See [calendar operations](server/CALENDAR.md) and [notification delivery](server/NOTIFICATIONS.md).

## Local staging

Create a private environment file outside the checkout with independent random hex values for LOCAL_DB_PASSWORD, LOCAL_MIGRATION_PASSWORD, LOCAL_APP_PASSWORD and LOCAL_JWT_SECRET. Use at least 48 random bytes per value. The defaults are clientflow_stage and localhost port 8080. Keep these credentials separate from production. The database initializes roles only on first startup with an empty volume. Do not attach an existing production volume.

Run from the repository root with STAGE_ENV set to that file's absolute path.

```sh
docker compose --env-file "$STAGE_ENV" config --quiet
docker compose --env-file "$STAGE_ENV" --profile ops build
docker compose --env-file "$STAGE_ENV" up -d --wait db
docker compose --env-file "$STAGE_ENV" run --rm migrate deploy --config prisma7.config.ts
docker compose --env-file "$STAGE_ENV" exec -T db psql -U postgres -d clientflow_stage -f /opt/grants.sql
docker compose --env-file "$STAGE_ENV" up -d --wait web worker
docker compose --env-file "$STAGE_ENV" ps
```

Open http://localhost:8080. The stack uses development settings on loopback, a private database network and no configured SMTP delivery. Use docker compose down with the same environment file to stop it and retain the named volume. A populated staging instance needs a verified backup before migrations.

## Database roles, backup and migration

Create clientflow_migrate as a dedicated schema owner with DDL privileges and clientflow_app as a non-owner login without superuser, role administration, replication, CREATE or inherited owner privileges. Revoke public schema creation from PUBLIC. Provision a separate read-only backup account with access to all application tables and sequences. Restrict connections to the intended database. Use PostgreSQL client tools matching the server major version or a compatible newer version.

Run the following operator commands from server with dependencies installed including Prisma CLI. Supply PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD and PGSSLMODE=verify-full through a secured environment. Install the appropriate CA for both libpq and Node. Use an absolute, new BACKUP directory on encrypted storage outside the repository. The script suppresses subprocess output to prevent accidental connection-string disclosure.

```sh
node scripts/database-ops.cjs backup "$BACKUP"
node scripts/database-ops.cjs verify "$BACKUP"
```

Retain the custom dump, SHA-256 file and source identity together. Store an independently protected checksum, rotate encrypted offsite copies and enable point-in-time recovery where available. Checksums and archive listing validate file integrity. Schedule regular isolated restore drills. Never pass a password on a command line.

Quiesce writes and stop workers for incompatible migrations. Review SQL, locks and expected downtime. Switch to clientflow_migrate credentials for the same host, port and database. Inspect pending migrations with the migration image's status command or Prisma migrate status in a restricted terminal. The guarded status script returns nonzero for pending changes or failures. Investigate failed migrations before continuing.

```sh
node scripts/database-ops.cjs status
node scripts/database-ops.cjs deploy "$BACKUP" "deploy-$PGDATABASE"
node scripts/database-ops.cjs status
node scripts/database-ops.cjs check
psql -X -v ON_ERROR_STOP=1 -f ../ops/grants.sql
```

Apply committed migrations in timestamp order via migrate deploy. The 17 migrations progress from users and CRM tables through settings, workspace foundation and ownership backfills, invitations, verification, assignments and versions, audit scope and immutability, notifications and deadline alerts. Keep the audit table owned by the migration role. The application receives only SELECT and INSERT on AuditLog and sequence usage. It requires DELETE on Notification for obsolete reminders. The grants file covers the other CRM and security tables. Review existing grants and role inheritance separately. Where possible give the worker a separate login limited to the permissions in server/CALENDAR.md. Workspace deletion is restricted by historical audit records. See [retention requirements](server/ACTIVITY_HISTORY.md).

Before routing traffic, compare record counts and selected fingerprints against the pre-migration snapshot. Verify constraints, indexes, audit triggers, runtime role permissions and authenticated workflows. Keep encrypted evidence of the deployed schema and checks.

## Isolated recovery and rollback

1. For a compatible application rollback, stop the worker, drain the API and roll back the static, API and worker image digests together. Keep compatible additive migrations in place.
2. For corruption or incompatible schema failure, pause writes and preserve forensic backups. Restore a verified trusted archive into a newly created, empty database on an isolated local PostgreSQL server. Disable external mail and worker startup. Use an isolated clientflow_recovery login and a name matching clientflow_recovery_ plus a lowercase identifier. Never connect the recovery environment to production services.
3. Set PGHOST=127.0.0.1, the isolated PGPORT, PGUSER=clientflow_recovery, PGDATABASE=clientflow_recovery_drill, the dedicated PGPASSWORD and PGSSLMODE=disable for loopback. Run the explicit command below only after checking the target. It refuses nonempty targets, restores in one transaction and skips owner and privilege restoration.

```sh
node scripts/database-ops.cjs verify "$BACKUP"
node scripts/database-ops.cjs restore "$BACKUP" "restore-empty-$PGDATABASE"
node scripts/database-ops.cjs check
```

4. Compare schema with the archived release, reconcile post-backup writes, review ownership, reapply grants and verify audit and authentication behavior. Older backups need the matching release's checks. Plan a separately authorized cutover and rollback window with the database owner. Never automatically replace the original database.

## Health, monitoring and launch checks

- Monitor /api/health/live for process liveness and /api/health/ready for a bounded database probe. Route traffic only after readiness succeeds. The API drains on SIGINT or SIGTERM and closes the probe pool and Prisma connections.
- Collect structured request IDs, route patterns, status and duration. Alert on sustained 5xx, 429, database pool exhaustion, readiness failures, unsuccessful reminder sweeps, outdated heartbeat, disk growth and missed backups. Keep logs access-controlled and redact infrastructure metadata. The worker health check allows one interval plus five minutes since a successful sweep.
- Test registration, controlled verification and invitation mail, sign-in and password revocation, tenant switching, restricted roles, contact conversion, task assignment and revision conflicts. Check private inboxes, calendar deadlines, a worker sweep, history and employee removal. Verify HTTPS, CSP, origins, no-store headers and proxy quotas. Exercise graceful restart, confirm logging contains no sensitive data and remove only tracked fixtures.
- Local checks cover builds, tests, isolated container startup and test-only database operations. Hosted CI, production TLS, external SMTP, managed database permissions, capacity, disaster recovery timing and domain routing require independent validation in their actual environments.
