import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { loadConfig } from "../src/config.mjs";
import {
  createEncryptedBackup,
  restoreEncryptedBackup,
  uploadEncryptedBackup,
  operationsStatus,
  startOperations,
  pruneLocalBackups,
} from "../src/operations.mjs";

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), "werkannahme-operations-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const key = randomBytes(32).toString("hex");

test("local backup retention removes only expired application-format archives", async (t) => {
  const directory = await workspace(t),
    databasePath = join(directory, "app.sqlite");
  const db = new DatabaseSync(databasePath);
  (await db.exec("CREATE TABLE fixture(id INTEGER); INSERT INTO fixture VALUES(1)"));
  db.close();
  const old = join(
    directory,
    "2020-01-01T00-00-00-000Z-00000000-0000-0000-0000-000000000001.enc",
  );
  const recent = join(
    directory,
    "2026-12-07T00-00-00-000Z-00000000-0000-0000-0000-000000000002.enc",
  );
  const unrelated = join(
    directory,
    "2020-01-01T00-00-00-000Z-00000000-0000-0000-0000-000000000003.enc",
  );
  await createEncryptedBackup({ databasePath, destinationPath: old, key });
  await createEncryptedBackup({ databasePath, destinationPath: recent, key });
  await writeFile(unrelated, "not an application backup");
  assert.equal(
    (await pruneLocalBackups(directory, 7, Date.parse("2026-12-07T12:00:00Z")))
      .removed,
    1,
  );
  assert.equal(existsSync(old), false);
  assert.equal(existsSync(recent), true);
  assert.equal(existsSync(unrelated), true);
  assert.equal(existsSync(databasePath), true);
});

test("production config rejects unsafe origins, missing storage/secrets and unbounded proxy trust", async (t) => {
  const directory = await workspace(t);
  const env = {
    NODE_ENV: "production",
    APP_DATA_DIR: directory,
    APP_PUBLIC_ORIGIN: "https://example.test",
    WEBHOOK_SECRET: randomBytes(32).toString("hex"),
  };
  assert.throws(
    () => loadConfig({ ...env, APP_DATA_DIR: "" }),
    /absolute APP_DATA_DIR/,
  );
  assert.throws(
    () => loadConfig({ ...env, WEBHOOK_SECRET: "short" }),
    /WEBHOOK_SECRET/,
  );
  assert.throws(
    () => loadConfig({ ...env, APP_PUBLIC_ORIGIN: "http://example.test" }),
    /HTTPS/,
  );
  assert.throws(
    () =>
      loadConfig({ ...env, APP_PUBLIC_ORIGIN: "https://example.test/path" }),
    /scheme and host/,
  );
  assert.throws(
    () => loadConfig({ ...env, TRUSTED_PROXY_ADDRESSES: "*" }),
    /explicit IP/,
  );
  assert.throws(
    () => loadConfig({ ...env, ENABLE_WHATSAPP_DELIVERY: "1" }),
    /ENABLE_WHATSAPP_WEBHOOK/,
  );
  assert.throws(
    () => loadConfig({ ...env, MAX_CONCURRENT_CALLS: "21" }),
    /MAX_CONCURRENT_CALLS/,
  );
  assert.throws(
    () => loadConfig({ ...env, ENABLE_BACKUPS: "1" }),
    /BACKUP_ENCRYPTION_KEY/,
  );
});

test("production config reads only explicit server environment credentials", async (t) => {
  const directory = await workspace(t);
  const source = join(directory, "reference.env");
  await writeFile(
    source,
    "VAPI_API_KEY=must-not-be-read\nTWILIO_AUTH_TOKEN=must-not-be-read\n",
  );
  const config = loadConfig({
    NODE_ENV: "production",
    APP_DATA_DIR: directory,
    APP_PUBLIC_ORIGIN: "https://example.test/",
    WEBHOOK_SECRET: randomBytes(32).toString("hex"),
    REFERENCE_ENV_PATH: source,
    VAPI_API_KEY: "explicit-environment-value",
    TRUSTED_PROXY_ADDRESSES: "127.0.0.1,::1",
  });
  assert.equal(config.credentials.VAPI_API_KEY, "explicit-environment-value");
  assert.equal(config.credentials.TWILIO_AUTH_TOKEN, undefined);
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.privateEnrollment, true);
  assert.equal(config.enforceLifecycle, true);
  assert.equal(config.voiceEnabled, false);
  assert.equal(config.deliveryEnabled, false);
  assert.equal(config.publicOrigin, "https://example.test");
  assert.deepEqual(config.trustedProxyAddresses, ["127.0.0.1", "::1"]);
  assert.equal(existsSync(join(directory, "webhook-secret")), false);
  assert.equal(
    await readFile(source, "utf8"),
    "VAPI_API_KEY=must-not-be-read\nTWILIO_AUTH_TOKEN=must-not-be-read\n",
  );
});

test("development config persists its secret and accepts a local isolated data directory", async (t) => {
  const directory = await workspace(t);
  const env = {
    APP_DATA_DIR: directory,
    REFERENCE_ENV_PATH: join(directory, "absent.env"),
  };
  const first = loadConfig(env);
  const second = loadConfig(env);
  assert.equal(first.host, "127.0.0.1");
  assert.equal(first.webhookSecret, second.webhookSecret);
  assert.match(first.webhookSecret, /^[a-f0-9]{64}$/);
});

test("encrypted backup restores live WAL records and preserves tenant boundaries", async (t) => {
  const directory = await workspace(t);
  const databasePath = join(directory, "source.sqlite");
  const db = new DatabaseSync(databasePath);
  try {
    (await db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA user_version=7; CREATE TABLE records(tenant_id TEXT, value TEXT); CREATE TABLE outbox(state TEXT); INSERT INTO records VALUES('business-a','private-a'),('business-b','private-b');",
    ));
    const destinationPath = join(directory, "backup.enc");
    const copied = await createEncryptedBackup({
      databasePath,
      destinationPath,
      key,
    });
    assert.ok(copied.bytes > 0);
    assert.equal(
      (await readFile(destinationPath)).includes(Buffer.from("private-a")),
      false,
    );
    const restoredPath = join(directory, "recovery", "app.sqlite");
    const restored = await restoreEncryptedBackup({
      backupPath: destinationPath,
      destinationPath: restoredPath,
      key,
    });
    assert.equal(restored.schemaVersion, 7);
    const recovery = new DatabaseSync(restoredPath);
    try {
      assert.deepEqual(
        (await recovery
          .prepare("SELECT tenant_id,value FROM records ORDER BY tenant_id")
          .all())
          .map((row) => ({ ...row })),
        [
          { tenant_id: "business-a", value: "private-a" },
          { tenant_id: "business-b", value: "private-b" },
        ],
      );
    } finally {
      recovery.close();
    }
    assert.deepEqual(
      (await readdir(directory)).filter((name) => name.startsWith(".backup-")),
      [],
    );
  } finally {
    db.close();
  }
});

test("restore rejects wrong key and tampering without publishing any database", async (t) => {
  const directory = await workspace(t);
  const databasePath = join(directory, "source.sqlite");
  const db = new DatabaseSync(databasePath);
  (await db.exec(
    "CREATE TABLE records(value TEXT); INSERT INTO records VALUES('keep');",
  ));
  db.close();
  const backupPath = join(directory, "backup.enc");
  await createEncryptedBackup({
    databasePath,
    destinationPath: backupPath,
    key,
  });
  const destinationPath = join(directory, "restored.sqlite");
  await assert.rejects(
    restoreEncryptedBackup({
      backupPath,
      destinationPath,
      key: randomBytes(32).toString("hex"),
    }),
  );
  assert.equal(existsSync(destinationPath), false);
  const corrupt = await readFile(backupPath);
  corrupt[60] ^= 0xff;
  const corruptPath = join(directory, "corrupt.enc");
  await writeFile(corruptPath, corrupt);
  await assert.rejects(
    restoreEncryptedBackup({ backupPath: corruptPath, destinationPath, key }),
  );
  assert.equal(existsSync(destinationPath), false);
  assert.deepEqual(
    (await readdir(directory)).filter((name) => name.startsWith(".restore-")),
    [],
  );
});

test("backup and restore refuse overwrite, missing source and existing WAL sidecar", async (t) => {
  const directory = await workspace(t);
  const databasePath = join(directory, "source.sqlite");
  const db = new DatabaseSync(databasePath);
  (await db.exec("CREATE TABLE records(value TEXT)"));
  db.close();
  const backupPath = join(directory, "backup.enc");
  await createEncryptedBackup({
    databasePath,
    destinationPath: backupPath,
    key,
  });
  const bytes = await readFile(backupPath);
  await assert.rejects(
    createEncryptedBackup({ databasePath, destinationPath: backupPath, key }),
    /already exists/,
  );
  assert.deepEqual(await readFile(backupPath), bytes);
  await assert.rejects(
    createEncryptedBackup({
      databasePath: join(directory, "missing.sqlite"),
      destinationPath: join(directory, "missing.enc"),
      key,
    }),
    /does not exist/,
  );
  assert.equal(existsSync(join(directory, "missing.sqlite")), false);
  await assert.rejects(
    restoreEncryptedBackup({ backupPath, destinationPath: databasePath, key }),
    /new destination/,
  );
  const newPath = join(directory, "new.sqlite");
  await writeFile(`${newPath}-wal`, "existing data");
  await assert.rejects(
    restoreEncryptedBackup({ backupPath, destinationPath: newPath, key }),
    /sidecar/,
  );
  assert.equal(await readFile(`${newPath}-wal`, "utf8"), "existing data");
});

test("S3 adapter signs encrypted uploads and reports provider rejection without retrying", async (t) => {
  const directory = await workspace(t);
  const file = join(directory, "backup.enc");
  await writeFile(file, "encrypted-test-fixture");
  const settings = {
    endpoint: "https://s3.eu-central.example.test",
    bucket: "private-backups",
    region: "eu-central-1",
    accessKeyId: "fixture-access",
    secretAccessKey: "fixture-secret",
    prefix: "my business",
  };
  let requests = 0;
  const uploaded = await uploadEncryptedBackup(file, settings, {
    date: new Date("2026-12-07T10:00:00Z"),
    fetchImpl: async (url, options) => {
      requests++;
      assert.equal(
        url,
        "https://s3.eu-central.example.test/private-backups/my%20business/backup.enc",
      );
      assert.equal(options.method, "PUT");
      assert.match(
        options.headers.Authorization,
        /^AWS4-HMAC-SHA256 Credential=fixture-access\/20261207\/eu-central-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/,
      );
      assert.ok(
        options.headers.Authorization.endsWith(
          "Signature=e2ee72a44fe468b80f3975155a4359cad94bbc4dbea3b2da8f7ab34457afb36c",
        ),
      );
      assert.equal(options.headers["x-amz-date"], "20261207T100000Z");
      const chunks = [];
      for await (const chunk of options.body) chunks.push(chunk);
      assert.equal(Buffer.concat(chunks).toString(), "encrypted-test-fixture");
      return new Response("", { status: 200 });
    },
  });
  assert.equal(uploaded.uploaded, true);
  assert.equal(requests, 1);
  await assert.rejects(
    uploadEncryptedBackup(file, settings, {
      fetchImpl: async (_, options) => {
        options.body.destroy();
        return new Response("denied", { status: 403 });
      },
    }),
    /HTTP 403/,
  );
  await assert.rejects(
    uploadEncryptedBackup(file, {
      ...settings,
      endpoint: "http://example.test",
    }),
    /configuration/,
  );
});

test("scheduled backup failures are visible and do not claim a recovery point", async (t) => {
  const directory = await workspace(t);
  const config = {
    dataDir: directory,
    databasePath: join(directory, "missing.sqlite"),
    backupDirectory: join(directory, "backups"),
    backupsEnabled: true,
    backupEncryptionKey: key,
    backupIntervalMs: 60000,
  };
  const operations = startOperations(config);
  await operations.stop();
  assert.equal(operations.snapshot().failed, true);
  assert.equal(operations.snapshot().lastSuccessAt, undefined);
  const db = new DatabaseSync(":memory:");
  try {
    (await db.exec(
      "CREATE TABLE outbox(state TEXT); INSERT INTO outbox VALUES('failed');",
    ));
    const report = (await operationsStatus(db, config));
    assert.equal(report.database.ok, true);
    assert.equal(report.backup.stale, true);
    assert.equal(report.backup.failed, true);
    assert.equal(report.storage.checked, true);
    assert.deepEqual(
      report.outbox.map((row) => ({ ...row })),
      [{ state: "failed", count: 1 }],
    );
  } finally {
    db.close();
  }
});
