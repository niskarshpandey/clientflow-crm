# ClientFlow - Known Issues and Verification Tracker

## BUG-001: Clear Filters
- Module: Lead Management
- Priority: Medium
- Status: Resolved
- Resolution: Reset search, status, priority, pagination and rows per page.
- Verification: Manual and automated browser checks passed.

## TEST-001: Backend Validation
- Module: Lead Management
- Priority: High
- Status: Completed
- Verification: 54 logged API checks passed.
- Coverage: Authentication, validation, normalization, pagination, account isolation and filtering.

## TEST-002: Final Regression Testing
- Priority: High
- Status: Local regression completed; latest results are recorded in the Day 22 section
- Backend: 2 automated tests passed.
- Frontend: 3 automated tests passed.
- Total logged PASS checks: 158.
- Backend build: Passed.
- Frontend build: Passed.
- ESLint: Passed.
- Remaining: Production environment smoke testing and broader regression coverage.

## BUG-002: Non-functional Global Search
- Module: Application Header
- Priority: Medium
- Status: Resolved
- Resolution: Implemented searchable Leads, Clients, Projects and Tasks.
- Verification: Manual and automated browser checks passed.
- Limitation: Results navigate to modules rather than individual record details.

## BUG-003: Non-functional Notification Bell
- Module: Application Header
- Priority: Medium
- Status: Resolved
- Resolution: Implemented upcoming project deadlines, task deadlines and overdue task notifications.
- Verification: Manual and automated browser checks passed.
- Limitation: On-demand refresh; no persistent read state or push notifications.

## BUG-004: Task Project Filter
- Module: Task Management
- Priority: Medium
- Status: Resolved
- Resolution: Implemented searchable project dropdown with integrated filtering.
- Verification: Manual and automated browser checks passed.

## SECURITY-001: Concurrent Password Changes
- Module: Account Security
- Priority: High
- Status: Resolved and regression tested
- Verification: Exactly one concurrent password change succeeds.
- Old JWT rejected across eight protected endpoints.
- Old and losing passwords rejected.
- Winning password and new JWT accepted.

## TODO-001: Mobile Responsiveness
- Priority: High
- Status: Completed - Local browser verification
- Implemented responsive mobile navigation and desktop sidebar restoration.
- Added hamburger menu, backdrop dismissal, Escape support and focus restoration.
- Improved responsive filters and dynamic viewport dialog heights.
- Manual mobile checks: 14/14 passed.
- Mobile navigation checks: 33/33 passed.
- Populated mobile checks: 20/20 passed.
- Verified four populated tables across three mobile and tablet viewport sizes.
- Verified lead form visibility, input, scrolling, cancellation and reset.
- Physical device, cross-browser and additional form coverage remain pending.

## TODO-002: Production Security
- Priority: High
- Status: Partially completed - local security hardening verified; production hardening pending
- Task: Review session storage, rate limiting, environment configuration, HTTPS and deployment security.

## TODO-003: Accessibility
- Priority: Medium
- Status: Pending
- Task: Improve keyboard navigation, dialog focus management and accessible controls.

## TODO-004: Test Data Management
- Priority: Medium
- Status: Completed for current regression suite; process-crash recovery pending
- Resolution: Isolated database and guarded fixture cleanup implemented. Original database fingerprints verified.

## TODO-005: Production Deployment
- Priority: High
- Status: Pending
- Task: Configure production database, backend, frontend, migrations and deployment smoke tests.

## TODO-006: Expanded Regression Coverage
- Priority: Medium
- Status: Partially completed - 70 automated tests passed on Day 22
- Task: Expand automated CRUD, account isolation, concurrency and cross-browser coverage.

## Day 15 Verification Summary
- Automated API tests: 2 passed, 0 failed.
- Automated browser tests: 3 passed, 0 failed.
- Logged PASS checks: 158.
- Dashboard and workspace record cleanup errors: 0.
- Backend build: Passed.
- Frontend build: Passed.
- ESLint: Passed.
- Local regression verification: Completed.
- Production readiness: Pending.

## TEST-003: Mobile and Full Regression Verification
- Priority: High
- Status: Passed - complete backend and frontend regression in isolated test environment
- Frontend Playwright cases: 5/5 passed.
- Backend API cases: 2/2 passed.
- Total logged verification checks: 211.
- Frontend build, backend build and ESLint passed.
- Seeded mobile and workspace record cleanup completed without errors.
- Temporary test accounts remain in the database.
- Combined regression encountered HTTP 429 due to rate limiting.
- Subsequent separate test runs passed after server recovery.
- Dedicated test environment and configurable rate limits implemented and verified on Day 17.
- Production security and deployment verification remain pending.

## Day 17: Security Hardening and Test Environment Isolation

- Status: Local implementation and runtime verification completed.
- Dedicated development and test PostgreSQL databases.
- Separate database roles with cross-database access denied.
- Strict test database configuration validation.
- Environment configuration validated using Zod.
- Development API: localhost:5000.
- Test API: localhost:5001.
- Development frontend: localhost:5173.
- Test frontend: localhost:5174.
- Test backend restricted to loopback access.
- Backend and frontend automated preflight checks implemented.
- Centralized JSON error handling implemented.
- HTTP 400, 404, 413, 415 and 500 responses verified.
- Internal error details hidden from clients.
- Independent login and registration rate limiters.
- Successful login requests excluded from login throttling.
- Successful registrations included in registration throttling.
- Global API and password-change rate limits verified.
- HTTP 429 and Retry-After headers verified.
- Helmet security headers and CORS configuration verified.
- Concurrent password changes and JWT revocation verified.
- Backend regression: 2/2 passed.
- Frontend regression: 5/5 passed in a single run.
- Previous combined regression HTTP 429 issue resolved locally.
- Backend and frontend production builds passed.
- Frontend ESLint passed.
- Dependency audits reported zero known vulnerabilities.
- Newly created authentication edge-case accounts cleaned up.
- Environment secret files excluded from Git.

### Remaining Production and Test Maintenance Tasks

- Persistent rate-limit storage for multi-instance deployment.
- Trusted reverse proxy configuration.
- Production HTTPS and deployment smoke testing.
- Production database least-privilege configuration.
- Cleanup of older temporary regression accounts.
- Automatic account cleanup across all regression tests.
- Convert remaining manual security checks into reusable tests.
- Expanded cross-browser and physical-device verification.
- Accessibility and dialog focus management improvements.
- Production readiness remains pending.


## Day 19 - Workspace Foundation Update

### Completed

- Workspace creation, listing and detail APIs.
- Membership-based workspace authorization.
- Header-based active workspace validation.
- Automated workspace security regression.
- Cross-account workspace access protection.
- Workspace-specific test account cleanup.
- Backend and frontend regression verification.

### Pending

- Workspace ownership migration for existing CRM entities.
- Workspace-aware dashboard and global search.
- Frontend workspace selector and context management.
- ADMIN, SUB_ADMIN and USER permission enforcement.
- Membership invitations, removal and revocation tests.
- Workspace creation quotas and abuse protection.
- Comprehensive cleanup of legacy automated test accounts.

The workspace foundation does not yet provide full CRM
tenant isolation. Existing CRM APIs remain user-scoped.

## Day 20 - Multi-Workspace Update

### Resolved

- Workspace ownership migration for all four CRM modules.
- Workspace-aware dashboard, search and notifications.
- Frontend workspace selector and context management.
- Cross-workspace record and relationship isolation.
- Duplicate React component keys.
- Prisma configuration TypeScript diagnostic.

### Verification

- Backend regression: 3/3 passed.
- Frontend regression: 6/6 passed.
- Both database migration states verified.
- All 175 original development records preserved.
- Browser console monitoring added to workspace switching test.

### Remaining

- ADMIN, SUB_ADMIN and USER permission enforcement.
- Shared workspace team access and record assignments.
- Workspace management UI.
- Membership invitations, removal and revocation.
- Workspace creation quotas.
- Full automated test account cleanup.
- Production security and deployment verification.
- Database backup restore rehearsal.

CRM records are now workspace-scoped while retaining
existing individual ownership restrictions.
Full team-based authorization remains pending.

## Day 21 - RBAC and Team Management Update

### Completed

- Centralized ADMIN, SUB_ADMIN and USER permission policies.
- Workspace member listing and workspace renaming authorization.
- Secure membership role updates and removal.
- Last administrator and personal workspace owner protection.
- Concurrent membership mutation protection.
- Secure invitation creation, listing and cancellation.
- Hashed invitation tokens and 48-hour expiration.
- Database-level invitation lifecycle constraints.
- Duplicate pending invitation protection.
- Administrator and workspace invitation rate limiting.

### Verification

- Backend regression: 26/26 passed.
- Invitation API scenarios: 20/20 passed.
- Invitation database assertions: 20/20 passed.
- Isolated invitation rate limiter scenarios: 10/10 passed.
- Development and test migrations: 10/10 applied.
- All 175 original development records preserved.
- Backend and frontend production builds passed.
- Frontend ESLint passed.
- Prisma and TypeScript validation passed.
- Development and test API health checks passed.
- User-reported manual application checks: 10/10 passed.

### Remaining Authorization and Security Tasks

- Implement email ownership verification.
- Implement secure invitation acceptance and delivery.
- Define outstanding invitation revocation policy.
- Implement workspace creation and management UI.
- Implement team and invitation management UI.
- Implement workspace-scoped CRM record assignments.
- Enforce role-based CRM record access consistently.
- Test authenticated invitation API quota exhaustion.
- Strengthen database expiration precision assertions.
- Add dedicated corrupted personal-owner regression coverage.
- Review invitation listing side effects and lock contention.
- Implement persistent rate-limit storage.
- Implement workspace creation quotas.
- Perform database backup restore rehearsal.
- Complete legacy test-account cleanup.
- Complete production security and deployment verification.

Current invitation management does not enable invitation
acceptance. CRM records retain individual ownership restrictions
until assignment-based authorization is implemented.

## Day 22 - Workspace Management and Email Verification

This section supersedes older milestone status statements where
the same tasks are explicitly resolved below. Historical verification
results remain unchanged.

### Resolved

- Workspace creation and management frontend.
- Workspace renaming and switching workflows.
- Workspace mutation concurrency controls.
- Email ownership verification.
- Secure email verification token lifecycle.
- Transactional verification email delivery through SMTP.
- Email verification banner and confirmation frontend.
- Account-specific cross-tab verification synchronization.
- Visibility-based synchronization fallback.
- Millisecond-precision invitation lifetime assertion.
- Cleanup of identified legacy temporary fixture records.
- Isolated cleanup across the current browser regression suite.

### Latest Verification

- Backend regression: 41/41 passed.
- Frontend regression: 29/29 passed.
- Total automated tests: 70/70 passed.
- Cross-tab synchronization: 4/4 passed.
- Frontend production build and ESLint passed.
- Development and test migrations: 11/11 applied each.
- All 370 original test records preserved.
- All 183 original development records reconciled.
- Three dedicated SMTP fixture records removed.
- Personal account verification intentionally preserved.
- Other 50 development accounts remain unverified.
- Verification token tables are empty.
- Development and test API health checks passed.
- Real verification email delivery to Gmail confirmed.
- Implementation checkpoint: 326b864.

## SECURITY-002: Email Ownership Verification

- Priority: High
- Status: Resolved and locally regression tested
- Verification: Secure token issuance, expiration, cooldown, account matching, atomic consumption and replay protection.
- Existing accounts are not automatically verified.
- Production transactional email configuration remains pending.

## BUG-005: Stale Email Verification Status Across Tabs

- Priority: Medium
- Status: Resolved and regression tested
- Resolution: Account-specific BroadcastChannel notification and backend status refresh.
- Fallback: Refresh when the browser tab becomes visible.
- Verification: Same-account synchronization, cross-account isolation, fake-event rejection and fallback behavior.
- Limitation: Immediate synchronization is limited to supported same-origin browser contexts.

## TODO-007: Secure Invitation Acceptance

- Priority: High
- Status: Pending
- Task: Implement authenticated acceptance using verified matching email.
- Enforce token validity, expiration, single-use acceptance and membership consistency.
- Define inviter permission revocation policy.
- Implement invitation email delivery and management UI.

## TODO-008: Team-Based CRM Authorization

- Priority: High
- Status: Pending
- Task: Implement workspace-scoped record assignments and role-based CRM authorization.
- Apply authorization consistently to CRUD, dashboard, search and relationships.
- Existing individual ownership restrictions remain active.

## TODO-009: Production Email Infrastructure

- Priority: High
- Status: Pending
- Task: Configure production sender domain, SPF, DKIM and DMARC.
- Implement durable delivery processing and controlled retries.
- Review SMTP quotas, abuse protection and delivery monitoring.
- Current development SMTP delivery is verified.

## TODO-010: Test Fixture Crash Recovery

- Priority: Medium
- Status: Pending
- Task: Recover tracked fixtures after unexpected test process termination.
- Add dedicated cleanup rollback and failure-path coverage.
- Current successful regression runs clean up their temporary records.

### Remaining Security and Operational Tasks

- Authenticated invitation API quota exhaustion testing.
- Dedicated corrupted personal-owner edge-case regression.
- Review invitation listing side effects and lock contention.
- Persistent rate-limit storage.
- Trusted reverse proxy configuration.
- Workspace creation quotas and abuse protection.
- Production database least-privilege configuration.
- Database backup restore rehearsal.
- Accessibility improvements.
- Expanded cross-browser and physical-device verification.
- Production HTTPS, deployment and smoke testing.

### Current Product Boundary

Local workspace management and email verification are operational.
Invitation acceptance, full shared-team CRM access, AI integration,
marketing automation and production deployment remain incomplete.
