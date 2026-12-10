# Deploy the full product with existing data

The full product needs one Node 24 process and a persistent SQLite database. The checked-in Vercel deployment serves only the public landing page. Environment variables cannot turn that static output into the application.

## Hosting choice

Use one always-on Node service with persistent storage. It can serve the landing page, Clerk login, owner and operator dashboards, settings, knowledge base, API, and browser voice webhook from the same HTTPS origin. A separate PostgreSQL database or frontend application is unnecessary.

Render Starter in Frankfurt with a 1 GB persistent disk is a proposed managed option. Its published starting cost is $7/month for compute and $0.25/month for storage, before tax and excess usage. Obtain cost approval before creating the service. See [Render pricing](https://render.com/pricing), [persistent disks](https://render.com/docs/disks), and [SSH access](https://render.com/docs/ssh).

Keep one application instance. SQLite storage must remain attached across restarts and deployments. An attached disk also means deployments require a brief interruption. Keep the existing Vercel deployment until the full product passes acceptance.

## Preserve the existing installation

1. Take a consistent encrypted backup with `scripts/backup.mjs`. Keep its recovery key private and outside Git.
2. Restore with `scripts/restore.mjs` into a new local file. Require integrity success and compare existing identities, businesses, approved profiles, and number assignments.
3. Transfer the encrypted backup over an authenticated channel to the selected host. Inject its recovery key through secret configuration.
4. Restore to `APP_DATA_DIR/app.sqlite` on the persistent disk before starting the application. Do not start against an empty directory or bootstrap replacement accounts. Restore refuses an existing database or WAL sidecar.
5. Keep the source database intact. Take a fresh backup immediately before cutover if it has changed since the preparation backup.
6. Run `node scripts/start.mjs` on Node 24, or build `deploy/Dockerfile` after importing the volume data. The image installs the locked production dependencies, including Clerk.

Do not commit the database, backups, recovery keys, `.env`, or authenticated transfer URLs. Do not copy a running SQLite file without its WAL; use the backup API.

## Server environment

Inject these values into the Node service, not the static Vercel build or browser code.

| Variable | Value or source |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | Host-provided port, or `8791` for the container |
| `APP_DATA_DIR` | Absolute persistent mount path, such as `/data` |
| `APP_PUBLIC_ORIGIN` | Exact verified HTTPS origin, without a path |
| `ADMIN_EMAIL` | Existing operator's verified Clerk email |
| `CLERK_PUBLISHABLE_KEY` | Existing Clerk instance's publishable key |
| `CLERK_SECRET_KEY` | Matching existing Clerk instance's server secret |
| `WEBHOOK_SECRET` | Preserve the installation's existing independent secret |
| `VAPI_API_KEY` | Existing Vapi credential for explicitly requested browser conversations |
| `ELEVENLABS_VOICE_ID` | Preserve the configured voice identifier |
| `BACKUP_ENCRYPTION_KEY` | Private 64-character hexadecimal recovery key |
| `ENABLE_BACKUPS` | `1`, with a writable private backup directory |
| `ENABLE_VOICE_WEBHOOK` | `0`; browser demo callbacks use their own admitted call records |
| `ENABLE_WHATSAPP_WEBHOOK` | `0` |
| `ENABLE_WHATSAPP_DELIVERY` | `0` |

Do not bootstrap a new operator with `OPERATOR_PHONE` or `OPERATOR_PASSWORD` on the migrated installation. Preserve existing authentication records. Do not provide Twilio sending credentials for this deployment. Configure an independent private off-host backup destination before relying on host-loss recovery. See [operations](operations.md).

The locally configured Clerk keys currently identify a development instance. Its existing linked owner was confirmed through Clerk's read-only user API. Do not replace these keys with keys from an empty production instance. Clerk production instances do not automatically contain development users. Any production identity migration must preserve the existing user-to-business mapping and be backed up and verified. See [Clerk environments](https://clerk.com/docs/guides/development/managing-environments) and [instance migration](https://clerk.com/docs/guides/development/migrating/clerk-to-clerk).

## Domain cutover

The inspected domain uses IONOS nameservers. Both apex and `www` resolve to Vercel, with the apex redirecting to `www`. The current `www` deployment redirects `/login` to `/`.

Preserve the IONOS MX records, SPF TXT record, DMARC record, mail-related DKIM records, and nameservers. A complete DNS record inventory still requires authenticated IONOS access. Public DNS lookup is not a complete zone export.

After testing the backend, connect the chosen canonical domain directly to it and change only the website's required A, AAAA, or CNAME records. Preserve the alternate-domain redirect. Set `APP_PUBLIC_ORIGIN` to the canonical domain and verify TLS, Host validation, and Clerk authorized origins.

If Vercel remains the public proxy, replace the landing-only redirect and security headers for application routes. Proxy the complete application to the persistent service. Verify forwarded Host behavior against the application's explicit host checks. Do not retain the static `script-src 'none'` or `microphone=()` policy on the product. See [Vercel external rewrites](https://vercel.com/docs/routing/rewrites).

## Acceptance

1. Run `npm run verify` and the project browser driver. Keep fixture evidence separate from public acceptance.
2. Open the public domain. Click Anmelden and require the Clerk sign-in form.
3. Sign in with the existing operator and owner. Confirm the correct existing businesses and approved knowledge. Do not create test accounts in the deployed installation.
4. Check owner access to operator routes and unrelated tenant IDs is denied. Use existing authorized identities for live checks.
5. Save an authorized settings change through the UI. Restart or redeploy, then confirm the saved change and existing identity mappings remain.
6. Start a browser voice demo for the existing business. Ask a question answered by its approved knowledge, then a follow-up that depends on the earlier turn. Verify audible answers and retained context. End the demo and confirm microphone release.
7. Verify no real phone calls, messages, number changes, or production assistant changes occurred.
8. Record the deployed URL, exact Git commit, public evidence, and any unverified requirement. Do not report the product published while only the landing page works.
