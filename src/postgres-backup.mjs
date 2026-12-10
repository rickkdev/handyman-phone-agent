import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { applicationTables, postgresTransaction } from "./postgres.mjs";
import { acquireJobLease, releaseJobLease } from "./security.mjs";

const magic = Buffer.from("BHPGBK01");
const bucket = "database-backups";
const prefix = "postgres/";
const expectedTables = new Set([
  ...applicationTables,
  "app_schema",
  "rate_limits",
  "webhook_inbox",
  "job_leases",
]);
const quote = (value) => `"${value.replaceAll('"', '""')}"`;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const rowHash = (rows, columns) =>
  hash(
    JSON.stringify(
      rows
        .map((row) => JSON.stringify(columns.map((column) => row[column])))
        .sort(),
    ),
  );

function encryptionKey(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value))
    throw new Error(
      "BACKUP_ENCRYPTION_KEY must contain 64 hexadecimal characters.",
    );
  return Buffer.from(value, "hex");
}

function validateSnapshot(snapshot) {
  if (
    snapshot?.format !== "buerohelfer-postgres" ||
    snapshot.version !== 1 ||
    !Array.isArray(snapshot.tables)
  )
    throw new Error("PostgreSQL backup format is unsupported.");
  const names = snapshot.tables.map((table) => table.name);
  if (
    names.length !== expectedTables.size ||
    new Set(names).size !== names.length ||
    names.some((name) => !expectedTables.has(name))
  )
    throw new Error("PostgreSQL backup table inventory is unsupported.");
  for (const table of snapshot.tables) {
    if (
      !Array.isArray(table.columns) ||
      !table.columns.length ||
      new Set(table.columns).size !== table.columns.length ||
      table.columns.some(
        (column) =>
          typeof column !== "string" || !/^[a-z_][a-z0-9_]*$/.test(column),
      ) ||
      !Array.isArray(table.rows) ||
      table.rows.some(
        (row) => !row || typeof row !== "object" || Array.isArray(row),
      ) ||
      !Array.isArray(table.dependencies) ||
      table.dependencies.some((name) => !expectedTables.has(name)) ||
      table.sha256 !== rowHash(table.rows, table.columns)
    )
      throw new Error(
        `PostgreSQL backup verification failed for table ${table.name}.`,
      );
  }
  return snapshot;
}

export async function createPostgresSnapshot(db) {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const inventory = (
      await client.query(`SELECT table_name,column_name FROM information_schema.columns
      WHERE table_schema='buerohelfer' ORDER BY table_name,ordinal_position`)
    ).rows;
    const dependencies = (
      await client.query(`SELECT child.relname AS child,parent.relname AS parent
      FROM pg_constraint c JOIN pg_class child ON child.oid=c.conrelid
      JOIN pg_class parent ON parent.oid=c.confrelid JOIN pg_namespace n ON n.oid=c.connamespace
      WHERE n.nspname='buerohelfer' AND c.contype='f'`)
    ).rows;
    const names = [...new Set(inventory.map((column) => column.table_name))];
    if (
      names.length !== expectedTables.size ||
      names.some((name) => !expectedTables.has(name))
    )
      throw new Error(
        "Application schema differs from the supported backup inventory.",
      );
    const tables = [];
    for (const name of names) {
      const columns = inventory
        .filter((column) => column.table_name === name)
        .map((column) => column.column_name);
      const rows = (
        await client.query(
          `SELECT ${columns.map(quote).join(",")} FROM buerohelfer.${quote(name)}`,
        )
      ).rows;
      tables.push({
        name,
        columns,
        rows,
        dependencies: [
          ...new Set(
            dependencies
              .filter((row) => row.child === name)
              .map((row) => row.parent),
          ),
        ],
        sha256: rowHash(rows, columns),
      });
    }
    await client.query("COMMIT");
    return {
      format: "buerohelfer-postgres",
      version: 1,
      createdAt: new Date().toISOString(),
      tables,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function encryptPostgresBackup(snapshot, key) {
  validateSnapshot(snapshot);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(key), nonce);
  cipher.setAAD(magic);
  const encrypted = Buffer.concat([
    cipher.update(gzipSync(Buffer.from(JSON.stringify(snapshot)))),
    cipher.final(),
  ]);
  return Buffer.concat([magic, nonce, cipher.getAuthTag(), encrypted]);
}

export function decryptPostgresBackup(bytes, key) {
  const input = Buffer.from(bytes);
  if (input.length < 37 || !input.subarray(0, 8).equals(magic))
    throw new Error("PostgreSQL encrypted backup header is invalid.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(key),
    input.subarray(8, 20),
  );
  decipher.setAAD(magic);
  decipher.setAuthTag(input.subarray(20, 36));
  const decrypted = Buffer.concat([
    decipher.update(input.subarray(36)),
    decipher.final(),
  ]);
  return validateSnapshot(JSON.parse(gunzipSync(decrypted).toString("utf8")));
}

export async function restorePostgresBackup(db, bytes, key) {
  const snapshot = decryptPostgresBackup(bytes, key);
  return postgresTransaction(db, async () => {
    const exists = (
      await db.query("SELECT oid FROM pg_namespace WHERE nspname='buerohelfer'")
    ).rows.length;
    if (exists)
      throw new Error(
        "Restore requires a destination without an existing buerohelfer schema.",
      );
    await db.query(
      await readFile(new URL("../sql/postgres.sql", import.meta.url), "utf8"),
    );
    await db.query("DELETE FROM buerohelfer.app_schema");
    const ordered = [];
    while (ordered.length < snapshot.tables.length) {
      const next = snapshot.tables.find(
        (table) =>
          !ordered.includes(table) &&
          table.dependencies.every((name) =>
            ordered.some((previous) => previous.name === name),
          ),
      );
      if (!next)
        throw new Error(
          "PostgreSQL backup contains unresolved table dependencies.",
        );
      ordered.push(next);
    }
    for (const table of ordered) {
      const statement = db.prepare(
        `INSERT INTO buerohelfer.${quote(table.name)} (${table.columns.map(quote).join(",")}) VALUES(${table.columns.map(() => "?").join(",")})`,
      );
      for (const row of table.rows)
        await statement.run(...table.columns.map((column) => row[column]));
    }
    const checks = [];
    for (const table of ordered) {
      const rows = await db
        .prepare(
          `SELECT ${table.columns.map(quote).join(",")} FROM buerohelfer.${quote(table.name)}`,
        )
        .all();
      if (
        rows.length !== table.rows.length ||
        rowHash(rows, table.columns) !== table.sha256
      )
        throw new Error(
          `PostgreSQL restore verification failed for table ${table.name}.`,
        );
      checks.push({
        table: table.name,
        rows: rows.length,
        sha256: table.sha256,
        matched: true,
      });
    }
    const invalid = (
      await db.query(`SELECT COUNT(*) AS count FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace
      WHERE n.nspname='buerohelfer' AND c.contype='f' AND NOT c.convalidated`)
    ).rows[0].count;
    if (invalid)
      throw new Error("PostgreSQL restored foreign keys are not validated.");
    await db.health();
    return {
      restored: true,
      verified: true,
      foreignKeysValid: true,
      createdAt: snapshot.createdAt,
      tables: checks,
    };
  });
}

function storageConfig(config) {
  const url = new URL(config.supabaseUrl);
  if (
    url.protocol !== "https:" ||
    !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/"
  )
    throw new Error("SUPABASE_URL must be the project's HTTPS origin.");
  if (!config.supabaseServiceRoleKey)
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is required for private backups.",
    );
  return {
    origin: url.origin,
    headers: {
      Authorization: `Bearer ${config.supabaseServiceRoleKey}`,
      apikey: config.supabaseServiceRoleKey,
    },
  };
}

async function storageRequest(config, path, init, fetchImpl) {
  const { origin, headers } = storageConfig(config);
  const response = await fetchImpl(`${origin}/storage/v1${path}`, {
    ...init,
    headers: { ...headers, ...init?.headers },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw new Error(
      `Private PostgreSQL backup storage request failed with status ${response.status}.`,
    );
  return response;
}

export async function downloadPostgresBackup(
  config,
  objectKey,
  { fetchImpl = fetch } = {},
) {
  if (!/^postgres\/[0-9TZ.:-]+-[a-f0-9-]+\.enc$/.test(objectKey))
    throw new Error("Backup object key is invalid.");
  const response = await storageRequest(
    config,
    `/object/authenticated/${bucket}/${objectKey}`,
    {},
    fetchImpl,
  );
  return Buffer.from(await response.arrayBuffer());
}

export async function runPostgresBackup(
  db,
  config,
  { fetchImpl = fetch } = {},
) {
  if (
    !config.supabaseUrl ||
    !config.supabaseServiceRoleKey ||
    !config.backupEncryptionKey
  )
    return { disabled: true, reason: "private_storage_credentials_missing" };
  encryptionKey(config.backupEncryptionKey);
  storageConfig(config);
  const previous = await db
    .prepare(
      "SELECT last_finished_at,last_result FROM job_leases WHERE name='backup'",
    )
    .get();
  let previousResult;
  try {
    previousResult = JSON.parse(previous?.last_result || "null");
  } catch {
    previousResult = null;
  }
  if (
    previousResult?.uploaded &&
    Date.parse(previous.last_finished_at) > Date.now() - 3600000
  )
    return { skipped: true, reason: "hourly_backup_not_due" };
  const lease = await acquireJobLease(db, "backup", 360000);
  if (!lease) return { skipped: true, reason: "already_running" };
  try {
    const latest = await db
      .prepare(
        "SELECT last_finished_at,last_result FROM job_leases WHERE name='backup'",
      )
      .get();
    let latestResult;
    try {
      latestResult = JSON.parse(latest?.last_result || "null");
    } catch {
      latestResult = null;
    }
    if (
      latestResult?.uploaded &&
      Date.parse(latest.last_finished_at) > Date.now() - 3600000
    ) {
      await db
        .prepare(
          "UPDATE job_leases SET lease_token=NULL,lease_until=0 WHERE name='backup' AND lease_token=?",
        )
        .run(lease.token);
      return { skipped: true, reason: "hourly_backup_not_due" };
    }
    const bucketResponse = await storageRequest(
      config,
      `/bucket/${bucket}`,
      {},
      fetchImpl,
    );
    if ((await bucketResponse.json()).public !== false)
      throw new Error(
        "PostgreSQL backups require a private database-backups bucket.",
      );
    const snapshot = await createPostgresSnapshot(db);
    const encrypted = encryptPostgresBackup(
      snapshot,
      config.backupEncryptionKey,
    );
    const objectKey = `${prefix}${snapshot.createdAt}-${randomUUID()}.enc`;
    await storageRequest(
      config,
      `/object/${bucket}/${objectKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "x-upsert": "false",
        },
        body: encrypted,
      },
      fetchImpl,
    );
    const downloaded = await downloadPostgresBackup(config, objectKey, {
      fetchImpl,
    });
    if (hash(downloaded) !== hash(encrypted))
      throw new Error("Uploaded PostgreSQL backup differs from its source.");
    decryptPostgresBackup(downloaded, config.backupEncryptionKey);
    const listing = await storageRequest(
      config,
      `/object/list/${bucket}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prefix,
          limit: 1000,
          sortBy: { column: "name", order: "asc" },
        }),
      },
      fetchImpl,
    );
    const objects = await listing.json();
    if (!Array.isArray(objects))
      throw new Error("Private backup storage listing is invalid.");
    const expired = objects
      .filter(
        (object) =>
          typeof object.name === "string" &&
          /^[0-9TZ.:-]+-[a-f0-9-]+\.enc$/.test(object.name) &&
          Date.parse(object.created_at) < Date.now() - 7 * 86400000,
      )
      .map((object) => `${prefix}${object.name}`);
    if (expired.length)
      await storageRequest(
        config,
        `/object/${bucket}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prefixes: expired }),
        },
        fetchImpl,
      );
    const result = {
      uploaded: true,
      verified: true,
      provider: "supabase_storage",
      sameProvider: true,
      objectKey,
      bytes: encrypted.length,
      tables: snapshot.tables.length,
      rows: snapshot.tables.reduce((sum, table) => sum + table.rows.length, 0),
      pruned: expired.length,
    };
    if (!(await releaseJobLease(db, lease, result)))
      throw new Error("PostgreSQL backup lease expired before completion.");
    return result;
  } catch (error) {
    await releaseJobLease(db, lease, { failed: true });
    throw error;
  }
}
