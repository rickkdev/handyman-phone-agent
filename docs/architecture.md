# Application architecture

The hosted product now uses Vercel Functions and Supabase PostgreSQL. [The deployment guide](full-product-deployment.md) describes the current serverless persistence, scheduling, identity migration and recovery boundaries. SQLite remains the local development and fixture backend and the preserved source for rollback. The historical process and storage details below describe that local mode.

Updated 10 December 2026 for the operator's code-first scope and Clerk customer login. There are no trials, application payment records, or monthly call quotas.

## Data ownership

One Node process owns a SQLite database on persistent storage. Every business record is tenant-scoped. Authentication determines owner identity; a request's telephone number never grants tenant access.

An operator is a separately provisioned account with an explicit role in business_access. Operator routes can select a target business. Owner routes always use the authenticated owner's tenant. Clerk authenticates owners with verified email and password. The app maps a Clerk user ID to one business after its verified primary email matches the operator-managed owner email. The operator sends Clerk invitations from the dashboard. The /admin route accepts only the verified primary email configured in ADMIN_EMAIL; customer access and the admin allowlist are checked server-side.

business_access owns the lifecycle: setup, active, suspended. Activation requires independent owner verification, approved facts, and a unique number assignment. Payments and customer contracts are external operator decisions. There is no trial clock or monthly usage gate.

Profiles contain an editable draft and an approved version. A voice call stores the approved snapshot and version at admission. Telephone knowledge tools use that snapshot. Owner changes and approval are separate operations and never run through caller tools.

## Module contracts

- src/db.mjs owns atomic core schema initialization and user_version migration. Unknown newer versions are rejected before schema changes.
- src/auth.mjs owns local password hashing and sessions. src/clerk-auth.mjs verifies Clerk sessions, links invited owners to businesses, and grants the configured admin email the operator role. src/control.mjs owns operator provisioning, invitations, lifecycle, local number assignment, audit, and usage projections.
- src/server.mjs owns HTTP parsing, origin/host checks, CSRF, explicit proxy-address trust, authenticated routing, and the delivery/voice maintenance timers.
- src/webhooks.mjs validates tenant-bound voice events and WhatsApp owner actions. The server verifies provider signatures, account, channel, and destination before invoking it.
- src/delivery.mjs owns notification consent, inbound service windows, persisted send attempts, delivery receipts, and uncertain-send reconciliation. It never trusts a payload recipient over the verified owner link.
- src/voice.mjs recovers missing final reports through read-only provider lookup. It never initiates a call.
- src/operations.mjs owns consistent encrypted backups, safe restore, S3-compatible uploads, local expiration, and storage/backup status.
- src/privacy.mjs owns tenant export and explicit retention. Production cleanup is not silently enabled.
- public/app.js exposes the operator dashboard and owner views. Operator business selection translates supported owner-view requests into explicit operator-scoped routes.

## Delivery states and external boundaries

Outbox jobs begin blocked. A configured worker validates recipient, consent, window, template, business lifecycle, and payload before claiming a durable lease. Provider acceptance and actual delivery are different states.

Definite rate-limit rejections receive bounded backoff. A network timeout, ambiguous server error, or expired in-flight lease becomes uncertain. An operator must reconcile it with a matching signed receipt or abandon it. There is no blind resend after uncertain acceptance. Blocked jobs rotate behind unchecked jobs, so another tenant's eligible delivery can progress. Simulated summaries are suppressed.

The application has no autonomous number purchasing, registration, carrier change, customer messaging, or deployment path. Real voice webhooks, WhatsApp webhooks, and delivery require explicit configuration gates. Production credentials come only from the injected environment; the protected reference project is not a production dependency.

## Alternatives considered

A separate database per business would complicate shared number assignment, operator visibility, and delivery. A single shared store with enforced tenant keys preserves the existing design and is covered by isolation tests.

Supabase/PostgreSQL could replace SQLite, but would require changing the synchronous SQL access model and hosting the application separately. Its free-tier pausing is a poor match for a telephone webhook that must remain available. No database migration is needed for two businesses before observing actual load.

A separate queue service would duplicate durable state ownership for this pilot. SQLite leases and one process cover the current deployment shape. Horizontal multi-process operation is not claimed.

## Verification boundary

Unit and HTTP checks use fixtures at provider boundaries. The reusable browser driver drives real UI controls against an isolated running application. Encrypted backup/restore is exercised locally. These checks do not prove German telephone quality, provider credit, production WhatsApp approval/delivery, off-host recovery, or actual carrier forwarding.
