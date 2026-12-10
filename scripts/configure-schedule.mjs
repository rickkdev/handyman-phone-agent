import { openPostgres } from "../src/postgres.mjs";

const origin = process.env.APP_PUBLIC_ORIGIN;
const secret = process.env.CRON_SECRET;
if (
  !origin?.startsWith("https://") ||
  new URL(origin).origin !== origin ||
  secret?.length < 32
)
  throw new Error(
    "Set APP_PUBLIC_ORIGIN and CRON_SECRET before configuring maintenance.",
  );
const db = await openPostgres(process.env.DATABASE_URL);
try {
  await db.query(
    "CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog",
  );
  await db.query(
    "CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions",
  );
  for (const [name, value] of [
    ["buerohelfer_origin", origin],
    ["buerohelfer_cron_secret", secret],
  ]) {
    const existing = (
      await db.query("SELECT id FROM vault.secrets WHERE name=$1", [name])
    ).rows[0];
    if (existing)
      await db.query("SELECT vault.update_secret($1,$2)", [existing.id, value]);
    else await db.query("SELECT vault.create_secret($1,$2)", [value, name]);
  }
  await db.query(`SELECT cron.schedule('buerohelfer-maintenance','* * * * *', $command$
    SELECT net.http_get(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='buerohelfer_origin') || '/api/internal/maintenance',
      headers := jsonb_build_object('Authorization','Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='buerohelfer_cron_secret')),
      timeout_milliseconds := 240000
    );
  $command$)`);
  const job = (
    await db.query(
      "SELECT jobid,jobname,schedule,active FROM cron.job WHERE jobname='buerohelfer-maintenance'",
    )
  ).rows[0];
  console.log(JSON.stringify(job));
} finally {
  await db.close();
}
