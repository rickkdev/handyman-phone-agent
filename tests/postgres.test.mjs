import { execFileSync } from "node:child_process";
import { createApp } from "../src/server.mjs";
import { handleVapi } from "../src/webhooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { openDatabase } from "../src/db.mjs";
import { initializeDelivery, recordInbound } from "../src/delivery.mjs";
import { emptyProfile, idempotent, createCallback } from "../src/domain.mjs";
import {
  openPostgres,
  postgresSql,
  postgresTransaction,
} from "../src/postgres.mjs";
import { migratePostgres } from "../scripts/migrate-postgres.mjs";

const adminUrl = process.env.TEST_POSTGRES_URL;

test("PostgreSQL SQL conversion preserves literals and response keys", () => {
  assert.equal(
    postgresSql(
      "SELECT 'What? end AS fooBar' AS question,created_at AS createdAt, end, CASE WHEN x=? THEN 1 ELSE 0 END FROM callbacks WHERE tenant_id=?",
    ),
    'SELECT \'What? end AS fooBar\' AS question,created_at AS "createdAt", "end", CASE WHEN x=$1 THEN 1 ELSE 0 END FROM buerohelfer."callbacks" WHERE tenant_id=$2',
  );
  assert.equal(
    postgresSql("SELECT CAST(? AS BIGINT) AS callCount"),
    'SELECT CAST($1 AS BIGINT) AS "callCount"',
  );
});

test(
  "real PostgreSQL migration, transactions, and concurrent domain behavior",
  {
    skip:
      !adminUrl &&
      "Set TEST_POSTGRES_URL to a disposable local PostgreSQL administrator database.",
  },
  async (t) => {
    const database = `buerohelfer_test_${randomUUID().replaceAll("-", "")}`;
    const admin = new pg.Pool({ connectionString: adminUrl, max: 1 });
    const directory = await mkdtemp(join(tmpdir(), "buerohelfer-postgres-"));
    const sourcePath = join(directory, "source.sqlite");
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    let first, second, source;
    let created = false;
    try {
      await admin.query(`CREATE DATABASE "${database}"`);
      created = true;
      await t.test("runtime refuses an uninitialized database", async () => {
        await assert.rejects(() => openPostgres(url.href));
      });
      source = await openDatabase(sourcePath);
      await initializeDelivery(source);
      const timestamp = new Date().toISOString();
      source
        .prepare(
          "INSERT INTO businesses(id,name,owner_phone,password_hash,created_at,owner_email,clerk_user_id) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          "fixture-owner",
          "Fixture business",
          "+493055501234",
          "fixture-only",
          timestamp,
          "fixture@example.test",
          "user_fixture_preserved",
        );
      source
        .prepare(
          "INSERT INTO business_access(tenant_id,status,updated_at) VALUES(?,'active',?)",
        )
        .run("fixture-owner", timestamp);
      const profile = {
        ...emptyProfile({ name: "Fixture business" }),
        services: "Fixture plumbing",
        serviceArea: "Fixture city",
        openingHours: "Every day",
        phone: "+493055501234",
        email: "fixture@example.test",
        faqs: "Fixture approved answer",
        appointmentRules: "Callback only",
        escalationRules: "Contact operator",
        timezone: "UTC",
        calendarHours: {
          days: [0, 1, 2, 3, 4, 5, 6],
          start: "00:00",
          end: "23:59",
        },
      };
      source
        .prepare(
          "INSERT INTO profiles(tenant_id,draft,approved,approved_version,updated_at) VALUES(?,?,?,1,?)",
        )
        .run(
          "fixture-owner",
          JSON.stringify(profile),
          JSON.stringify(profile),
          timestamp,
        );
      source
        .prepare("INSERT INTO sessions VALUES(?,?,?,?)")
        .run(
          "fixture-session-hash",
          "fixture-owner",
          "fixture-csrf",
          1900000000000,
        );
      await source.close();
      source = null;
      await t.test(
        "every source row and relationship survives migration",
        async () => {
          const report = await migratePostgres({
            sourcePath,
            connectionString: url.href,
          });
          assert.equal(report.verified, true);
          assert.ok(report.tables.length >= 28);
          assert.ok(
            report.tables.every(
              (table) => table.matched && table.foreignKeysValid,
            ),
          );
          assert.equal(
            report.tables.find(({ table }) => table === "businesses")
              .sourceRows,
            1,
          );
        },
      );
      first = await openPostgres(url.href);
      second = await openPostgres(url.href);
      await t.test(
        "refresh retains the complete migration marker including security tables",
        async () => {
          const output = execFileSync(
            process.execPath,
            ["scripts/refresh-migration.mjs", sourcePath, sourcePath],
            {
              env: { ...process.env, DATABASE_URL: url.href },
              encoding: "utf8",
            },
          );
          assert.equal(JSON.parse(output).verified, true);
          assert.equal(
            (
              await migratePostgres({
                sourcePath,
                connectionString: url.href,
                verifyOnly: true,
              })
            ).verified,
            true,
          );
        },
      );
      await t.test(
        "identity, epoch integers, alias case, and schema isolation survive",
        async () => {
          const row = await first
            .prepare(
              "SELECT clerk_user_id AS clerkUserId FROM businesses WHERE id=?",
            )
            .get("fixture-owner");
          assert.equal(row.clerkUserId, "user_fixture_preserved");
          const session = await first
            .prepare("SELECT expires_at FROM sessions")
            .get();
          assert.equal(session.expires_at, 1900000000000);
          assert.equal(
            (
              await first.query(
                "SELECT to_regclass('public.businesses') AS name",
              )
            ).rows[0].name,
            null,
          );
          assert.equal((await first.health()).ok, true);
        },
      );
      await t.test(
        "verify-only accepts the exact source and import refuses populated target",
        async () => {
          assert.equal(
            (
              await migratePostgres({
                sourcePath,
                connectionString: url.href,
                verifyOnly: true,
              })
            ).verified,
            true,
          );
          await assert.rejects(
            () => migratePostgres({ sourcePath, connectionString: url.href }),
            /already contains a completed migration/,
          );
        },
      );
      await t.test(
        "a planted changed record makes preservation verification fail",
        async () => {
          await first
            .prepare("UPDATE businesses SET name=? WHERE id=?")
            .run("Changed fixture", "fixture-owner");
          await assert.rejects(
            () =>
              migratePostgres({
                sourcePath,
                connectionString: url.href,
                verifyOnly: true,
              }),
            /Record verification failed for table businesses/,
          );
          await first
            .prepare("UPDATE businesses SET name=? WHERE id=?")
            .run("Fixture business", "fixture-owner");
        },
      );
      await t.test(
        "a rejected nested transaction rolls back every write",
        async () => {
          await assert.rejects(
            () =>
              postgresTransaction(first, async () => {
                await first
                  .prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)")
                  .run(
                    "rollback-fixture",
                    "fixture",
                    "pending",
                    "fixture",
                    timestamp,
                  );
                await postgresTransaction(first, async () => {
                  await first
                    .prepare("UPDATE businesses SET name=? WHERE id=?")
                    .run("Must roll back", "fixture-owner");
                });
                throw new Error("planted rollback");
              }),
            /planted rollback/,
          );
          assert.equal(
            await first
              .prepare("SELECT id FROM operation_events WHERE id=?")
              .get("rollback-fixture"),
            undefined,
          );
          assert.equal(
            (
              await first
                .prepare("SELECT name FROM businesses WHERE id=?")
                .get("fixture-owner")
            ).name,
            "Fixture business",
          );
        },
      );
      await t.test(
        "concurrent idempotent commands run their effect once across pools",
        async () => {
          let effects = 0;
          const command = (db) =>
            idempotent(
              db,
              "fixture-owner",
              "fixture",
              "same-key",
              { value: 1 },
              async () => {
                effects++;
                await new Promise((resolve) => setTimeout(resolve, 20));
                return { result: "completed", effects };
              },
            );
          const results = await Promise.all([command(first), command(second)]);
          assert.deepEqual(results, [
            { result: "completed", effects: 1 },
            { result: "completed", effects: 1 },
          ]);
          assert.equal(effects, 1);
          await assert.rejects(
            () =>
              idempotent(
                first,
                "fixture-owner",
                "fixture",
                "same-key",
                { value: 2 },
                async () => ({}),
              ),
            { status: 409 },
          );
        },
      );
      await t.test(
        "concurrent overlapping callbacks cannot both commit",
        async () => {
          const start = new Date(Date.now() + 2 * 86400000);
          start.setUTCHours(10, 0, 0, 0);
          const input = {
            callerName: "Fixture caller",
            callerPhone: "+493055509999",
            reason: "Fixture callback",
            start: start.toISOString(),
            end: new Date(start.getTime() + 1800000).toISOString(),
          };
          const create = (db, key) =>
            idempotent(db, "fixture-owner", "callback", key, input, () =>
              createCallback(db, "fixture-owner", input),
            );
          const results = await Promise.allSettled([
            create(first, "first"),
            create(second, "second"),
          ]);
          assert.equal(
            results.filter(({ status }) => status === "fulfilled").length,
            1,
          );
          assert.equal(
            results.find(({ status }) => status === "rejected").reason.status,
            409,
          );
          const callback = await first
            .prepare("SELECT start,end FROM callbacks")
            .get();
          assert.equal(callback.end, input.end);
        },
      );
      await t.test(
        "concurrent voice admission preserves global capacity and duplicate calls converge",
        async () => {
          await first
            .prepare(
              "UPDATE business_access SET status='active' WHERE tenant_id=?",
            )
            .run("fixture-owner");
          await first
            .prepare("INSERT INTO number_assignments VALUES(?,?,?)")
            .run("fixture-number", "+493055501234", "fixture-owner");
          const config = {
            voiceEnabled: true,
            enforceLifecycle: true,
            maxConcurrentCalls: 1,
            maxConcurrentCallsPerBusiness: 1,
            publicOrigin: "https://example.invalid",
            credentials: {},
          };
          const request = (db, id) =>
            handleVapi(db, config, {
              message: {
                type: "assistant-request",
                call: { id, phoneNumberId: "fixture-number" },
              },
            });
          const results = await Promise.allSettled([
            request(first, "call-a"),
            request(second, "call-b"),
          ]);
          assert.equal(
            results.filter((r) => r.status === "fulfilled").length,
            1,
          );
          assert.equal(
            results.find((r) => r.status === "rejected").reason.status,
            503,
          );
          const admitted = await first
            .prepare("SELECT provider_id FROM calls WHERE status='in_progress'")
            .get();
          const duplicates = await Promise.all([
            request(first, admitted.provider_id),
            request(second, admitted.provider_id),
          ]);
          assert.deepEqual(duplicates[0], duplicates[1]);
          assert.equal(
            (
              await first
                .prepare(
                  "SELECT COUNT(*) AS count FROM calls WHERE status='in_progress'",
                )
                .get()
            ).count,
            1,
          );
        },
      );
      await t.test(
        "delivery inbound UPSERT handles scalar max and BIGINT correctly",
        async () => {
          await recordInbound(first, "fixture-owner", 1900000000000);
          await recordInbound(first, "fixture-owner", 1800000000000);
          assert.equal(
            (
              await first
                .prepare("SELECT last_inbound_at FROM delivery_preferences")
                .get()
            ).last_inbound_at,
            1900000000000,
          );
        },
      );
      await t.test(
        "failed backup does not prevent other scheduled phases",
        async () => {
          const originalFetch = globalThis.fetch;
          globalThis.fetch = async (input, options) => {
            if (String(input).startsWith("https://fixture.supabase.co/"))
              return new Response("unavailable", { status: 503 });
            return originalFetch(input, options);
          };
          let app;
          try {
            app = await createApp({
              databasePath: url.href,
              port: 0,
              serverless: true,
              credentials: {},
              cronSecret: "fixture-cron-secret",
              supabaseUrl: "https://fixture.supabase.co",
              supabaseServiceRoleKey: "fixture-server-key",
              backupEncryptionKey: "a".repeat(64),
              voiceEnabled: false,
              deliveryEnabled: false,
            });
            const origin = await app.listen();
            const response = await fetch(origin + "/api/internal/maintenance", {
              headers: { Authorization: "Bearer fixture-cron-secret" },
            });
            assert.equal(response.status, 503);
            const result = await response.json();
            assert.equal(result.backup.failed, true);
            assert.equal(result.calls.disabled, true);
            assert.equal(result.delivery.disabled, true);
          } finally {
            globalThis.fetch = originalFetch;
            await app?.close();
          }
        },
      );
    } finally {
      if (source) await source.close();
      if (first) await first.close();
      if (second) await second.close();
      if (created)
        await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`);
      await admin.end();
      await rm(directory, { recursive: true, force: true });
    }
  },
);
