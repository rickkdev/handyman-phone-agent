# Operate and recover Werkannahme

For the hosted Vercel/Supabase product, use [the full-product operations and recovery guide](full-product-deployment.md). It uses database leases, Supabase Cron and encrypted PostgreSQL snapshots in private Storage. The persistent-directory, SQLite backup and container commands below apply to local operation and the preserved rollback source.

This procedure prepares one application process with SQLite on persistent storage. Deployment, provider changes, real calls, messages, and production data deletion require the operator's separate permission. The code and synthetic checks do not prove a running production service.

## Start the application

1. Use Node 24 or later. Run `npm run verify` at the deployed revision before release.
2. Attach persistent storage and set an absolute `APP_DATA_DIR`. The database is `app.sqlite` within that directory.
3. Inject an HTTPS `APP_PUBLIC_ORIGIN` and a random `WEBHOOK_SECRET` of at least 32 characters through the host's secret mechanism.
4. Supply `ADMIN_EMAIL`, `OPERATOR_PHONE`, and `OPERATOR_PASSWORD` for first operator setup. Login uses the email address and password. The contact phone uses international format. Use a password of at least 12 characters. Remove `OPERATOR_PHONE` and `OPERATOR_PASSWORD` after operator creation if desired. Keep `ADMIN_EMAIL` for Clerk operator access. For an existing operator without a stored email, set `ADMIN_EMAIL` and restart. The existing account, password, and role persist.
5. Run `node scripts/start.mjs`. The startup message reports which provider gates are enabled. A gate does not establish a working provider connection.
6. Check `/api/health` from the host. Configure an independent HTTPS monitor and an operator alert destination before relying on the service.
7. Test restart persistence and operator login before connecting any provider number.

Production never loads credentials from `../phone-agent-template/.env`. Supply scoped credentials directly through the host. Local development may still read the allowed development credentials from the reference without changing that file.

`HOST` defaults to `0.0.0.0` in production and `127.0.0.1` in development. `PORT` defaults to 8791. Set `TRUSTED_PROXY_ADDRESSES` only to the actual ingress socket IP addresses. An empty list trusts no forwarded client headers. Do not copy arbitrary proxy addresses from a request. Verify the selected host's ingress behavior before relying on client-address rate limits.

The optional container artifact is `deploy/Dockerfile`. Build it with `docker build -f deploy/Dockerfile -t werkannahme .`. Mount persistent storage at `/data`, inject configuration, and publish the service only after deployment permission. The container runs as the `node` user. The Docker health check tests application HTTP availability, not telephone or WhatsApp delivery.

## Enable providers only after permission

1. Assign dedicated project resources through the operator interface. An entered number is an assignment, not a verified live route.
2. Set `ENABLE_VOICE_WEBHOOK=1` only after telephone configuration and use are authorized. Supply `VAPI_API_KEY` and the separate project webhook secret.
3. Set `ENABLE_WHATSAPP_WEBHOOK=1` only after the sender and incoming callback configuration are authorized. Supply the Twilio account and authentication token plus the sender in international format.
4. Set `ENABLE_WHATSAPP_DELIVERY=1` only when real sending is authorized. Supply the approved summary template SID and set `WHATSAPP_SUMMARY_TEMPLATE_APPROVED=1` only after checking provider approval.
5. Exercise real incoming calls, saved summaries, owner commands, out-of-window templates, delivery callbacks, and failures with the agreed controlled recipients.

There is no monthly call quota or automatic billing. `MAX_CALL_DURATION_SECONDS` defaults to 600. `MAX_CONCURRENT_CALLS` defaults to 4, and `MAX_CONCURRENT_CALLS_PER_BUSINESS` defaults to 2. These are operational limits to prevent stuck calls and infrastructure overload. They do not measure carrier entitlement or guarantee spending limits.

## Create encrypted backups

1. Generate a 32-byte random key in a secure environment. Set `BACKUP_ENCRYPTION_KEY` to its 64 hexadecimal characters through secret entry.
2. Store a recovery copy of the key outside the application host. Losing the key makes the backups unusable.
3. Set `BACKUP_DIRECTORY` to a writable directory outside any public files. It defaults to `backups` within the data directory.
4. Run `node scripts/backup.mjs <new-encrypted-backup-path>` for a manual backup. The destination must not exist.
5. Set `ENABLE_BACKUPS=1` to take a backup on startup and once per `BACKUP_INTERVAL_MS`. The default interval is one hour. A failed operation is recorded and retried at the next interval.
6. Check the operator operations status after every configuration change. A missing recovery point, old backup, failed operation, or missing off-host upload must remain visible.

Backups use SQLite's online backup API, then AES-256-GCM encryption with a random nonce. A final backup file appears only after encryption completes. The plaintext snapshot is removed after the operation. Do not copy only `app.sqlite` while the application is running. SQLite can hold committed records in its WAL file. [Node SQLite backup API](https://nodejs.org/docs/latest-v24.x/api/sqlite.html#sqlitebackupsourceDb-path-options).

For off-host copies, configure a private S3-compatible bucket and scoped credentials using `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, and `BACKUP_S3_SECRET_ACCESS_KEY`. The endpoint must be an HTTPS origin. The application uploads only the encrypted artifact. Keep public access disabled. A successful PUT confirms provider acceptance; a restore drill from a downloaded object proves recoverability.

Scheduled backups expire application-format local archives older than `BACKUP_RETENTION_DAYS`, which defaults to seven days. The cleanup ignores unrecognized files and symlinks. Configure and authorize the remote bucket lifecycle separately; the application does not delete remote objects. Monitor disk space. Local backup files alone cannot survive loss of the host. A backup upload failure must not be treated as an off-host recovery point.

## Restore into a clean instance

1. Keep the existing instance and its database intact. Stop forwarding if the incident requires returning callers to the previous handling.
2. Retrieve an encrypted backup from the independent destination. Obtain the recovery key through secure entry.
3. Set `BACKUP_ENCRYPTION_KEY` in the recovery process.
4. Run `node scripts/restore.mjs <encrypted-backup-path> <new-database-path>`.
5. Confirm the command reports integrity success. Restore refuses an existing database or WAL sidecar and does not replace live data. Authentication failure or corruption leaves no published restored database.
6. Start a clean application instance whose `APP_DATA_DIR/app.sqlite` is the restored file. Reuse the separately preserved webhook secret and provider configuration.
7. Verify both tenant accounts, approved facts, callbacks, pending deliveries, and sessions through the application. Review ambiguous pending sends before re-enabling delivery.
   Apply the agreed content retention before enabling external delivery so old restored records are not sent. The authenticated operator endpoint `POST /api/operator/retention` requires `{"confirm":"DELETE_EXPIRED_CONTENT"}` and currently expires content after 30 days and redacted events after 90 days. Obtain production deletion authorization and confirm these periods before running it on customer data.
8. Reconnect controlled routing only after the recovery checks pass. Record the backup timestamp and recovery duration privately.

Run the restore drill with fictional businesses before the first live customer and after changes to schema or backup configuration. A local restore proves the file format and record recovery. It does not prove that the off-host bucket, host replacement, or carrier rollback works.

## Respond to failures

- For an unavailable application, use the customer's saved carrier rollback procedure. Provider fallback must operate independently of this process. Do not promise that suspending a business changes carrier forwarding.
- For provider credit or connectivity failure, preserve saved records and inspect visible jobs. Add funds or change provider settings only with permission.
- For failed WhatsApp delivery, inspect the provider status and consent/template prerequisites. Do not blindly replay a send whose provider acceptance is unknown.
- For low disk space, stop unneeded growth and make a verified off-host backup before any authorized cleanup. The operations view flags less than 100 MiB free.
- For backup failure, check storage, encryption configuration, and bucket permissions. Console messages omit credentials and provider response bodies.
- For an application release failure, restart the previous known revision against a compatible database copy. Do not downgrade an unknown schema in place.

SIGTERM and SIGINT stop scheduled backups, wait for the in-flight backup and application shutdown, and allow up to 35 seconds before exit. Configure the host's termination grace period accordingly. Pending delivery recovery is handled by the delivery worker.
