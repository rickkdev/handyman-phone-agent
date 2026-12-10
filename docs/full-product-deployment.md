# Deploy the full product

The existing Node application runs as a Vercel Function. Supabase PostgreSQL stores business data, sessions, rate limits, webhook claims, delivery state and scheduled-job leases. The browser sends audio directly to Vapi. Provider credentials stay in the function.

## Preserve and import data

Create a consistent encrypted SQLite backup with `scripts/backup.mjs`, restore it with `scripts/restore.mjs`, and retain both the source database and private recovery key outside Git.

Set `DATABASE_URL` to the Supabase transaction-pooler connection string. Run:

```sh
node --env-file=.env.migration scripts/migrate-postgres.mjs --source /private/restored.sqlite --report /private/import-report.json
node --env-file=.env.migration scripts/migrate-postgres.mjs --source /private/restored.sqlite --verify-only
```

The importer requires the existing schema and complete source table inventory. It refuses an occupied target. It imports into the private `buerohelfer` schema, compares every table's canonical row hash, and checks every foreign-key relationship before committing. Runtime startup refuses a database without a verified import marker. Database TLS verifies Supabase's certificate and hostname using the checked-in public CA certificate.

Domain transactions pin one connection and acquire a shared PostgreSQL advisory lock. This preserves SQLite's serialized admission, callback conflict and idempotency decisions. It favors correctness for this small installation over write concurrency. Provider requests run outside database transactions.

## Vercel configuration

Link the existing project and inspect its domains before deployment. `vercel.json` sends all routes to `api/index.mjs` in Frankfurt. The existing renderer serves the complete public site, login, dashboards and assets. The function starts no recurring timers and binds no listening port.

Configure these server environment variables in the Vercel project:

| Variable | Source |
| --- | --- |
| `DATABASE_URL` | Supabase Connect panel, transaction pooler |
| `APP_PUBLIC_ORIGIN` | Exact canonical HTTPS origin |
| `ADMIN_EMAIL` | Existing operator's verified Clerk email |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Matching verified Clerk instance |
| `WEBHOOK_SECRET` | Preserve the existing installation's secret |
| `VAPI_API_KEY` | Existing Vapi key for authorized browser demos |
| `ELEVENLABS_VOICE_ID` | Existing optional voice selection |
| `CRON_SECRET` | Independent random secret of at least 32 characters |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase API settings, server-side only |
| `BACKUP_ENCRYPTION_KEY` | Private 64-character hexadecimal recovery key |
| `ENABLE_VOICE_WEBHOOK` | `0` unless telephone use is separately authorized |
| `ENABLE_WHATSAPP_WEBHOOK`, `ENABLE_WHATSAPP_DELIVERY` | `0` unless messaging is separately authorized |
| `ENABLE_BACKUPS` | `0`; the old SQLite timer is not used on Vercel |

Never upload `.env`, `.local`, `.audit`, databases or authenticated URLs. `.vercelignore` excludes local state and credentials.

## Scheduled work and recovery

Run `scripts/configure-schedule.mjs` with `DATABASE_URL`, `APP_PUBLIC_ORIGIN` and `CRON_SECRET` set. It configures one Supabase `pg_cron` job each minute and stores the HTTP authentication secret in Vault. The job invokes `/api/internal/maintenance`. An expiring database lease prevents overlapping workers. Backup runs before bounded provider batches. Retention deletion remains an explicit operator command.

Create the private Supabase Storage bucket `database-backups`. The function takes an hourly consistent PostgreSQL snapshot, encrypts it with AES-256-GCM, uploads it, downloads and authenticates it, and retains seven days of objects. Monitoring reads durable job results and reports stale or failed backups.

```sh
node --env-file=.env.recovery scripts/restore-postgres.mjs --backup /private/postgres-backup.enc
```

Restoration requires a separate empty PostgreSQL database and refuses an existing application schema. It validates every table hash and relationship. Storage is separate from the database but remains in the same Supabase project. It does not protect against deleting the project or losing the account. Retain the recovery key independently.

## Clerk production migration

Keep the original development instance and database mapping until production users are imported and verified. Clerk does not copy users when creating a production instance. Export and import users through the Clerk CLI. API exports omit password hashes. This installation's owner approved email-code sign-in for preserved accounts.

Save the production user list privately. Run `scripts/migrate-clerk-identities.mjs <private-user-list.json>` to validate each existing subject against the production user's external ID and verified email. Use `--apply` only when production login is ready. It preserves business IDs and records previous/new Clerk subjects in the operator audit for rollback. Switch matching Vercel keys together. Do not activate an empty instance.

Clerk's production frontend, account portal and authentication mail require the records returned by `clerk deploy status`. Preserve IONOS nameservers and existing website, MX, SPF, DKIM and DMARC records. Do not add a duplicate DMARC record.

## Verification and rollback

Run `npm run verify`. Set `TEST_POSTGRES_URL` to an owned isolated local PostgreSQL cluster to run database concurrency and backup restoration checks. Set `VERIFY_POSTGRES_URL` for the browser driver to create and remove its own isolated PostgreSQL fixture database. The failure control must exit nonzero. These fixtures never connect to Vapi or send messages.

Public acceptance separately requires existing Clerk login, correct business data, cross-tenant denials, settings and approved knowledge surviving redeployment, a real browser voice conversation with a contextual follow-up, and an observed scheduled invocation. A build or fixture result does not prove these.

Keep the previous Vercel deployment ID and original encrypted SQLite backup. A Vercel rollback preserves PostgreSQL but can return the landing-only site. Returning to SQLite after public writes requires exporting and reconciling those new writes first. The original source snapshot alone is not a lossless rollback after cutover.

## Free trial limits

The requested trial is non-commercial. Vercel Hobby is restricted to personal non-commercial use. Supabase Free has a 500 MB database, 1 GB Storage, 5 GB egress and two active-project limit, with inactivity pausing. The encrypted backup retention and minute maintenance schedule must stay within these limits. No paid plan or add-on is enabled without approval. See [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Supabase pricing](https://supabase.com/pricing).

If the original SQLite service appended records during preparation, `scripts/refresh-migration.mjs <imported-baseline.sqlite> <fresh-snapshot.sqlite>` supports a guarded final refresh. It requires the destination's original application tables to match the imported baseline exactly, refuses source updates/deletions, imports only additional rows, and verifies the entire new snapshot before commit. Hosted writes or changed source records require deliberate reconciliation. Run the normal importer with `--verify-only` afterward. Keep both encrypted source backups.
