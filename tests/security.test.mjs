import assert from "node:assert/strict";
import test from "node:test";
import { openDatabase, transaction } from "../src/db.mjs";
import { hash } from "../src/domain.mjs";
import {
  consumeLimit,
  claimWebhook,
  completeWebhook,
  releaseWebhook,
  acquireJobLease,
  releaseJobLease,
} from "../src/security.mjs";

async function fixture(t) {
  const db = await openDatabase(":memory:");
  await db.exec(`
    CREATE TABLE IF NOT EXISTS rate_limits(key_hash TEXT PRIMARY KEY, reset_at BIGINT NOT NULL,count INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS webhook_inbox(provider TEXT,event_id TEXT,digest TEXT,lease_token TEXT,
      lease_until BIGINT,completed INTEGER DEFAULT 0,PRIMARY KEY(provider,event_id));
    CREATE TABLE IF NOT EXISTS job_leases(name TEXT PRIMARY KEY,lease_token TEXT,lease_until BIGINT,
      last_started_at TEXT,last_finished_at TEXT,last_result TEXT);
  `);
  t.after(() => db.close());
  return db;
}

test("rate limits persist denied attempts, isolate keys, and reset expired windows", async (t) => {
  const db = await fixture(t);
  await consumeLimit(db, "auth:192.0.2.1", 2, 60000);
  await consumeLimit(db, "auth:192.0.2.1", 2, 60000);
  await assert.rejects(consumeLimit(db, "auth:192.0.2.1", 2, 60000), { status: 429 });
  await consumeLimit(db, "auth:192.0.2.2", 2, 60000);
  const row = await db.prepare("SELECT * FROM rate_limits WHERE key_hash=?").get(hash("auth:192.0.2.1"));
  assert.equal(row.count, 3);
  assert.equal(row.key_hash.includes("192.0.2.1"), false);
  await db.prepare("UPDATE rate_limits SET reset_at=0 WHERE key_hash=?").run(row.key_hash);
  await consumeLimit(db, "auth:192.0.2.1", 2, 60000);
  assert.equal((await db.prepare("SELECT count FROM rate_limits WHERE key_hash=?").get(row.key_hash)).count, 1);
});

test("concurrent rate-limit attempts admit only the configured count", async (t) => {
  const db = await fixture(t);
  const attempts = await Promise.allSettled(Array.from({ length: 10 }, () => consumeLimit(db, "shared", 3)));
  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 3);
  assert.equal(attempts.filter((attempt) => attempt.status === "rejected" && attempt.reason.status === 429).length, 7);
});

test("webhook claims reject conflicts and concurrent work, then retain completion", async (t) => {
  const db = await fixture(t);
  const claim = await claimWebhook(db, "fixture", "message-1", hash("body"));
  await assert.rejects(claimWebhook(db, "fixture", "message-1", hash("other")), { status: 409 });
  await assert.rejects(claimWebhook(db, "fixture", "message-1", hash("body")), { status: 503 });
  await completeWebhook(db, claim);
  assert.equal((await claimWebhook(db, "fixture", "message-1", hash("body"))).duplicate, true);
  assert.equal(await releaseWebhook(db, claim), false);
  assert.equal((await claimWebhook(db, "other-provider", "message-1", hash("body"))).duplicate, false);
});

test("expired webhook claims can be retried and an old worker cannot complete them", async (t) => {
  const db = await fixture(t);
  const first = await claimWebhook(db, "fixture", "retry-1", hash("body"));
  await db.prepare("UPDATE webhook_inbox SET lease_until=0 WHERE provider=? AND event_id=?").run("fixture", "retry-1");
  const second = await claimWebhook(db, "fixture", "retry-1", hash("body"));
  assert.notEqual(first.token, second.token);
  await assert.rejects(completeWebhook(db, first), { status: 503 });
  assert.equal(await releaseWebhook(db, first), false);
  assert.equal(await releaseWebhook(db, second), true);
  const third = await claimWebhook(db, "fixture", "retry-1", hash("body"));
  await completeWebhook(db, third);
});

test("lost webhook ownership rolls back the business mutation in its transaction", async (t) => {
  const db = await fixture(t);
  await db.exec("CREATE TABLE fixture_mutations(value TEXT)");
  const claim = await claimWebhook(db, "fixture", "rollback-1", hash("body"));
  await db.prepare("UPDATE webhook_inbox SET lease_until=0 WHERE provider=? AND event_id=?").run("fixture", "rollback-1");
  await assert.rejects(transaction(db, async () => {
    await db.prepare("INSERT INTO fixture_mutations VALUES(?)").run("must roll back");
    await completeWebhook(db, claim);
  }), { status: 503 });
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM fixture_mutations").get()).count, 0);
});

test("job leases prevent overlap, reject stale workers, and retain the successful result", async (t) => {
  const db = await fixture(t);
  const first = await acquireJobLease(db, "maintenance");
  assert.ok(first);
  assert.equal(await acquireJobLease(db, "maintenance"), null);
  await db.prepare("UPDATE job_leases SET lease_until=0 WHERE name=?").run("maintenance");
  const second = await acquireJobLease(db, "maintenance");
  assert.notEqual(first.token, second.token);
  assert.equal(await releaseJobLease(db, first, { wrong: true }), false);
  assert.equal(await releaseJobLease(db, second, { checked: 5, disabled: true }), true);
  const state = await db.prepare("SELECT * FROM job_leases WHERE name=?").get("maintenance");
  assert.equal(state.lease_token, null);
  assert.ok(state.last_started_at);
  assert.ok(state.last_finished_at);
  assert.deepEqual(JSON.parse(state.last_result), { checked: 5, disabled: true });
  assert.ok(await acquireJobLease(db, "maintenance"));
});
