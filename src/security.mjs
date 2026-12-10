import { randomUUID } from "node:crypto";
import { transaction } from "./db.mjs";
import { fail, hash } from "./domain.mjs";

async function databaseTime(db) {
  const expression =
    db.dialect === "postgres"
      ? "CAST(FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000) AS BIGINT)"
      : "CAST(unixepoch('subsec') * 1000 AS INTEGER)";
  return (await db.prepare(`SELECT ${expression} AS milliseconds`).get())
    .milliseconds;
}

export async function consumeLimit(db, key, maximum, windowMs = 60000) {
  const consume = async () => {
    const time = await databaseTime(db);
    return db
      .prepare(
        `INSERT INTO rate_limits(key_hash,reset_at,count) VALUES(?,?,1)
      ON CONFLICT(key_hash) DO UPDATE SET
      reset_at=CASE WHEN rate_limits.reset_at<=? THEN excluded.reset_at ELSE rate_limits.reset_at END,
      count=CASE WHEN rate_limits.reset_at<=? THEN 1 ELSE rate_limits.count+1 END
      RETURNING count`,
      )
      .get(hash(key), time + windowMs, time, time);
  };
  const row =
    db.dialect === "postgres"
      ? await consume()
      : await transaction(db, consume);
  if (row.count > maximum)
    fail(429, "Zu viele Versuche. Bitte später erneut versuchen.");
}

export async function claimWebhook(
  db,
  provider,
  eventId,
  digest,
  leaseMs = 120000,
) {
  return transaction(db, async () => {
    const time = await databaseTime(db);
    const existing = await db
      .prepare(
        "SELECT digest,completed,lease_until FROM webhook_inbox WHERE provider=? AND event_id=?",
      )
      .get(provider, eventId);
    if (existing?.digest !== undefined && existing.digest !== digest)
      fail(
        409,
        "Diese Nachrichten-ID wird bereits mit anderen Daten verarbeitet.",
      );
    if (existing?.completed)
      return { provider, eventId, token: null, duplicate: true };
    if (existing?.lease_until > time)
      fail(
        503,
        "Diese Nachricht wird bereits verarbeitet. Bitte erneut versuchen.",
      );
    const token = randomUUID();
    await db
      .prepare(
        `INSERT INTO webhook_inbox(provider,event_id,digest,lease_token,lease_until,completed)
      VALUES(?,?,?,?,?,0) ON CONFLICT(provider,event_id) DO UPDATE SET
      lease_token=excluded.lease_token,lease_until=excluded.lease_until`,
      )
      .run(provider, eventId, digest, token, time + leaseMs);
    return { provider, eventId, token, duplicate: false };
  });
}

export async function completeWebhook(db, claim) {
  const time = await databaseTime(db);
  const result = await db
    .prepare(
      `UPDATE webhook_inbox SET completed=1,lease_token=NULL,lease_until=?
    WHERE provider=? AND event_id=? AND lease_token=? AND completed=0 AND lease_until>?`,
    )
    .run(time, claim.provider, claim.eventId, claim.token, time);
  if (!result.changes)
    fail(503, "Die Verarbeitung dieser Nachricht muss erneut versucht werden.");
}

export async function releaseWebhook(db, claim) {
  const result = await db
    .prepare(
      `UPDATE webhook_inbox SET lease_token=NULL,lease_until=0
    WHERE provider=? AND event_id=? AND lease_token=? AND completed=0`,
    )
    .run(claim.provider, claim.eventId, claim.token);
  return result.changes === 1;
}

export async function acquireJobLease(db, name, leaseMs = 300000) {
  return transaction(db, async () => {
    const time = await databaseTime(db);
    const token = randomUUID();
    const row = await db
      .prepare(
        `INSERT INTO job_leases(name,lease_token,lease_until,last_started_at)
      VALUES(?,?,?,?) ON CONFLICT(name) DO UPDATE SET
      lease_token=excluded.lease_token,lease_until=excluded.lease_until,last_started_at=excluded.last_started_at
      WHERE job_leases.lease_until IS NULL OR job_leases.lease_until<=?
      RETURNING lease_token`,
      )
      .get(name, token, time + leaseMs, new Date(time).toISOString(), time);
    return row ? { name, token, leaseUntil: time + leaseMs } : null;
  });
}

export async function releaseJobLease(db, lease, result) {
  const time = await databaseTime(db);
  const changed = await db
    .prepare(
      `UPDATE job_leases SET lease_token=NULL,lease_until=0,
    last_finished_at=?,last_result=? WHERE name=? AND lease_token=? AND lease_until>?`,
    )
    .run(
      new Date(time).toISOString(),
      JSON.stringify(result),
      lease.name,
      lease.token,
      time,
    );
  return changed.changes === 1;
}
