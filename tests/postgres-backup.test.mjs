import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import {
  applicationTables,
  openPostgres,
  postgresTransaction,
} from "../src/postgres.mjs";
import {
  createPostgresSnapshot,
  encryptPostgresBackup,
  decryptPostgresBackup,
  restorePostgresBackup,
  runPostgresBackup,
} from "../src/postgres-backup.mjs";

const key = randomBytes(32).toString("hex");
const emptyHash = createHash("sha256").update("[]").digest("hex");
const emptySnapshot = () => ({
  format: "buerohelfer-postgres",
  version: 1,
  createdAt: new Date().toISOString(),
  tables: [
    ...applicationTables,
    "app_schema",
    "rate_limits",
    "webhook_inbox",
    "job_leases",
  ].map((name) => ({
    name,
    columns: ["id"],
    rows: [],
    dependencies: [],
    sha256: emptyHash,
  })),
});

test("PostgreSQL backups encrypt, round-trip, and reject tampering or the wrong key", () => {
  const snapshot = emptySnapshot();
  const encrypted = encryptPostgresBackup(snapshot, key);
  assert.deepEqual(decryptPostgresBackup(encrypted, key), snapshot);
  assert.equal(encrypted.includes(Buffer.from("buerohelfer-postgres")), false);
  assert.notDeepEqual(encryptPostgresBackup(snapshot, key), encrypted);
  const corrupted = Buffer.from(encrypted);
  corrupted[corrupted.length - 1] ^= 1;
  assert.throws(() => decryptPostgresBackup(corrupted, key));
  assert.throws(() =>
    decryptPostgresBackup(encrypted, randomBytes(32).toString("hex")),
  );
  assert.throws(
    () => decryptPostgresBackup(Buffer.from("invalid"), key),
    /header/,
  );
  assert.throws(
    () => encryptPostgresBackup(snapshot, "short"),
    /64 hexadecimal/,
  );
});

test("PostgreSQL backup manifests reject missing tables and changed rows", () => {
  const missing = emptySnapshot();
  missing.tables.pop();
  assert.throws(() => encryptPostgresBackup(missing, key), /inventory/);
  const changed = emptySnapshot();
  changed.tables[0].rows.push({ id: "unhashed-change" });
  assert.throws(
    () => encryptPostgresBackup(changed, key),
    /verification failed/,
  );
});

const adminUrl = process.env.TEST_POSTGRES_URL;
test(
  "real PostgreSQL encrypted backups restore identities and verify private Storage upload",
  {
    skip:
      !adminUrl &&
      "Set TEST_POSTGRES_URL to a disposable local PostgreSQL administrator database.",
  },
  async (t) => {
    const base = new URL(adminUrl);
    assert.ok(
      ["localhost", "127.0.0.1"].includes(base.hostname),
      "backup fixtures require a local PostgreSQL server",
    );
    const admin = new pg.Pool({ connectionString: adminUrl, max: 1 });
    const databases = [];
    const connections = [];
    const open = async () => {
      const name = `backup_fixture_${randomUUID().replaceAll("-", "")}`;
      await admin.query(`CREATE DATABASE "${name}"`);
      databases.push(name);
      const url = new URL(adminUrl);
      url.pathname = `/${name}`;
      const db = await openPostgres(url.href, {
        allowUnmigrated: true,
        max: 1,
      });
      connections.push(db);
      return db;
    };
    try {
      const source = await open();
      await postgresTransaction(source, async () => {
        await source.query(
          await readFile(
            new URL("../sql/postgres.sql", import.meta.url),
            "utf8",
          ),
        );
        await source
          .prepare(
            "UPDATE app_schema SET source_digest=?,source_version=2,imported_at=? WHERE id=1",
          )
          .run("fixture-source", new Date().toISOString());
        await source
          .prepare(
            "INSERT INTO businesses(id,name,owner_phone,password_hash,created_at,owner_email,clerk_user_id) VALUES(?,?,?,?,?,?,?)",
          )
          .run(
            "fixture-owner",
            "Fixture business",
            "+493055501234",
            "fixture-only",
            new Date().toISOString(),
            "fixture@example.test",
            "user_fixture_preserved",
          );
        await source
          .prepare(
            "INSERT INTO profiles(tenant_id,draft,approved,approved_version,updated_at) VALUES(?,?,?,1,?)",
          )
          .run(
            "fixture-owner",
            '{"name":"Draft"}',
            '{"name":"Approved"}',
            new Date().toISOString(),
          );
        await source
          .prepare("INSERT INTO sessions VALUES(?,?,?,?)")
          .run(
            "fixture-session-hash",
            "fixture-owner",
            "fixture-csrf",
            1900000000000,
          );
        await source
          .prepare("INSERT INTO rate_limits VALUES(?,?,?)")
          .run("fixture-ip-hash", 1900000000000, 3);
        await source
          .prepare("INSERT INTO webhook_inbox VALUES(?,?,?,?,?,?)")
          .run("fixture", "event-one", "fixture-body-hash", null, 0, 1);
      });
      let bytes;
      await t.test(
        "consistent snapshots restore all records and relationships into an empty database",
        async () => {
          const snapshot = await createPostgresSnapshot(source);
          assert.equal(snapshot.tables.length, applicationTables.length + 4);
          bytes = encryptPostgresBackup(snapshot, key);
          const restored = await open();
          const result = await restorePostgresBackup(restored, bytes, key);
          assert.equal(result.verified, true);
          assert.equal(result.foreignKeysValid, true);
          assert.ok(result.tables.every((table) => table.matched));
          assert.equal(
            (
              await restored
                .prepare("SELECT clerk_user_id FROM businesses WHERE id=?")
                .get("fixture-owner")
            ).clerk_user_id,
            "user_fixture_preserved",
          );
          assert.equal(
            (await restored.prepare("SELECT expires_at FROM sessions").get())
              .expires_at,
            1900000000000,
          );
          assert.equal(
            (await restored.prepare("SELECT approved FROM profiles").get())
              .approved,
            '{"name":"Approved"}',
          );
          assert.equal(
            (await restored.prepare("SELECT count FROM rate_limits").get())
              .count,
            3,
          );
          await assert.rejects(
            () => restorePostgresBackup(restored, bytes, key),
            /without an existing/,
          );
          assert.equal(
            (
              await restored
                .prepare("SELECT COUNT(*) AS count FROM businesses")
                .get()
            ).count,
            1,
          );
        },
      );
      await t.test(
        "uploaded backup is downloaded, authenticated, and pruned only within its prefix",
        async () => {
          let uploaded, deleted;
          let uploads = 0;
          const config = {
            supabaseUrl: "https://fixtureproject.supabase.co",
            supabaseServiceRoleKey: "fixture-server-key",
            backupEncryptionKey: key,
          };
          const fetchImpl = async (input, init) => {
            const url = new URL(input);
            assert.equal(url.origin, config.supabaseUrl);
            assert.equal(init.redirect, "error");
            assert.equal(
              init.headers.Authorization,
              "Bearer fixture-server-key",
            );
            if (url.pathname.includes("/bucket/"))
              return Response.json({ public: false });
            if (url.pathname.includes("/object/list/"))
              return Response.json([
                {
                  name: "2020-01-01T00:00:00.000Z-00000000-0000-0000-0000-000000000000.enc",
                  created_at: "2020-01-01T00:00:00Z",
                },
                { name: "unrelated.enc", created_at: "2020-01-01T00:00:00Z" },
                { name: "../private-data", created_at: "2020-01-01T00:00:00Z" },
              ]);
            if (init.method === "DELETE") {
              deleted = JSON.parse(init.body).prefixes;
              return Response.json([]);
            }
            if (init.method === "POST") {
              uploaded = Buffer.from(init.body);
              uploads++;
              return Response.json({ Key: "fixture" });
            }
            return new Response(uploaded);
          };
          const result = await runPostgresBackup(source, config, { fetchImpl });
          assert.equal(result.uploaded, true);
          assert.equal(result.verified, true);
          assert.equal(result.sameProvider, true);
          assert.equal(result.pruned, 1);
          assert.deepEqual(deleted, [
            "postgres/2020-01-01T00:00:00.000Z-00000000-0000-0000-0000-000000000000.enc",
          ]);
          const restored = await open();
          assert.equal(
            (await restorePostgresBackup(restored, uploaded, key)).verified,
            true,
          );
          assert.equal(
            (await runPostgresBackup(source, config, { fetchImpl })).reason,
            "hourly_backup_not_due",
          );
          assert.equal(uploads, 1);
          const job = await source
            .prepare(
              "SELECT last_result,lease_token FROM job_leases WHERE name='backup'",
            )
            .get();
          assert.equal(JSON.parse(job.last_result).verified, true);
          assert.equal(job.lease_token, null);
        },
      );
      await t.test("a bad upload never records backup success", async () => {
        await source
          .prepare(
            "UPDATE job_leases SET last_finished_at=NULL,last_result=NULL WHERE name='backup'",
          )
          .run();
        const config = {
          supabaseUrl: "https://fixtureproject.supabase.co",
          supabaseServiceRoleKey: "fixture-server-key",
          backupEncryptionKey: key,
        };
        await assert.rejects(
          () =>
            runPostgresBackup(source, config, {
              fetchImpl: async (url, init) =>
                url.includes("/bucket/")
                  ? Response.json({ public: false })
                  : init.method === "POST"
                    ? Response.json({})
                    : new Response("wrong-bytes"),
            }),
          /differs from its source/,
        );
        const job = await source
          .prepare(
            "SELECT last_result,lease_token FROM job_leases WHERE name='backup'",
          )
          .get();
        assert.deepEqual(JSON.parse(job.last_result), { failed: true });
        assert.equal(job.lease_token, null);
      });
      await t.test("a public bucket is rejected before upload", async () => {
        let uploads = 0;
        const config = {
          supabaseUrl: "https://fixtureproject.supabase.co",
          supabaseServiceRoleKey: "fixture-server-key",
          backupEncryptionKey: key,
        };
        await assert.rejects(
          () =>
            runPostgresBackup(source, config, {
              fetchImpl: async (url, init) => {
                if (init.method === "POST") uploads++;
                return Response.json({ public: true });
              },
            }),
          /require a private/,
        );
        assert.equal(uploads, 0);
      });
    } finally {
      for (const db of connections) await db.close();
      for (const name of databases)
        await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.end();
    }
  },
);
