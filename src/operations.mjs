import { DatabaseSync, backup } from "node:sqlite";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  readFileSync,
  statfsSync,
  statSync,
} from "node:fs";
import {
  mkdir,
  mkdtemp,
  open,
  link,
  unlink,
  rmdir,
  writeFile,
  readdir,
  lstat,
} from "node:fs/promises";
import { dirname, basename, resolve, join } from "node:path";
import { pipeline } from "node:stream/promises";

const magic = Buffer.from("WERKANNAHME_BACKUP_V1\n");

function encryptionKey(key) {
  if (typeof key !== "string" || !/^[a-f0-9]{64}$/i.test(key))
    throw new Error(
      "BACKUP_ENCRYPTION_KEY must contain 64 hexadecimal characters.",
    );
  return Buffer.from(key, "hex");
}

async function removeTemporary(directory, files) {
  for (const file of files) {
    try {
      await unlink(file);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  await rmdir(directory);
}

async function inspectDatabase(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const checks = await db.prepare("PRAGMA integrity_check").all();
    if (
      checks.length !== 1 ||
      Object.values(checks[0])[0] !== "ok" ||
      (await db.prepare("PRAGMA foreign_key_check").all()).length
    )
      throw new Error("Database integrity check failed.");
    return (await db.prepare("PRAGMA user_version").get()).user_version;
  } finally {
    db.close();
  }
}

export async function createEncryptedBackup({
  databasePath,
  destinationPath,
  key,
}) {
  const secret = encryptionKey(key);
  const destination = resolve(destinationPath);
  if (!existsSync(databasePath))
    throw new Error("Backup source database does not exist.");
  if (existsSync(destination))
    throw new Error("Backup destination already exists.");
  await mkdir(dirname(destination), { recursive: true });
  const temporary = await mkdtemp(join(dirname(destination), ".backup-"));
  const snapshot = join(temporary, "snapshot.sqlite");
  const encrypted = join(temporary, "backup.enc");
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    await backup(db, snapshot);
    await inspectDatabase(snapshot);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, nonce);
    cipher.setAAD(magic);
    await writeFile(encrypted, Buffer.concat([magic, nonce]), {
      mode: 0o600,
      flag: "wx",
    });
    await pipeline(
      createReadStream(snapshot),
      cipher,
      createWriteStream(encrypted, { flags: "a" }),
    );
    const handle = await open(encrypted, "a");
    try {
      await handle.write(cipher.getAuthTag());
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(encrypted, destination);
    return {
      path: destination,
      bytes: statSync(destination).size,
      createdAt: new Date().toISOString(),
    };
  } finally {
    db.close();
    await removeTemporary(temporary, [
      snapshot,
      `${snapshot}-wal`,
      `${snapshot}-shm`,
      encrypted,
    ]);
  }
}

export async function restoreEncryptedBackup({
  backupPath,
  destinationPath,
  key,
}) {
  const secret = encryptionKey(key);
  const destination = resolve(destinationPath);
  if (
    [destination, `${destination}-wal`, `${destination}-shm`].some(existsSync)
  )
    throw new Error(
      "Restore requires a new destination without existing database or sidecar files.",
    );
  const source = await open(backupPath, "r");
  let length, header, tag;
  try {
    length = (await source.stat()).size;
    if (length <= magic.length + 12 + 16)
      throw new Error("Backup format is invalid.");
    header = Buffer.alloc(magic.length + 12);
    await source.read(header, 0, header.length, 0);
    if (!header.subarray(0, magic.length).equals(magic))
      throw new Error("Backup format is invalid.");
    tag = Buffer.alloc(16);
    await source.read(tag, 0, 16, length - 16);
  } finally {
    await source.close();
  }
  await mkdir(dirname(destination), { recursive: true });
  const temporary = await mkdtemp(join(dirname(destination), ".restore-"));
  const snapshot = join(temporary, "restored.sqlite");
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      secret,
      header.subarray(magic.length),
    );
    decipher.setAAD(magic);
    decipher.setAuthTag(tag);
    await pipeline(
      createReadStream(backupPath, { start: header.length, end: length - 17 }),
      decipher,
      createWriteStream(snapshot, { flags: "wx", mode: 0o600 }),
    );
    const schemaVersion = await inspectDatabase(snapshot);
    const handle = await open(snapshot, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(snapshot, destination);
    return { path: destination, schemaVersion };
  } finally {
    await removeTemporary(temporary, [
      snapshot,
      `${snapshot}-wal`,
      `${snapshot}-shm`,
    ]);
  }
}

const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
const encoded = (value) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export async function uploadEncryptedBackup(
  path,
  settings,
  { fetchImpl = fetch, date = new Date() } = {},
) {
  const endpoint = new URL(settings.endpoint);
  if (
    endpoint.protocol !== "https:" ||
    endpoint.origin !== settings.endpoint ||
    !settings.bucket ||
    !settings.region ||
    !settings.accessKeyId ||
    !settings.secretAccessKey
  )
    throw new Error("S3 backup configuration is incomplete or invalid.");
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  const payloadHash = digest.digest("hex");
  const stamp = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const objectKey = [settings.prefix || "werkannahme", basename(path)].join(
    "/",
  );
  const uri = `/${[settings.bucket, ...objectKey.split("/")].map(encoded).join("/")}`;
  const headers = {
    host: endpoint.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": stamp,
  };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonicalHeaders = Object.keys(headers)
    .sort()
    .map((key) => `${key}:${headers[key]}\n`)
    .join("");
  const canonicalRequest = [
    "PUT",
    uri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${day}/${settings.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    stamp,
    scope,
    createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");
  const signingKey = hmac(
    hmac(
      hmac(hmac(`AWS4${settings.secretAccessKey}`, day), settings.region),
      "s3",
    ),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");
  const response = await fetchImpl(`${endpoint.origin}${uri}`, {
    method: "PUT",
    headers: {
      ...headers,
      Authorization: `AWS4-HMAC-SHA256 Credential=${settings.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      "Content-Type": "application/octet-stream",
      "Content-Length": String(statSync(path).size),
    },
    body: createReadStream(path),
    duplex: "half",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw new Error(
      `Off-host backup upload failed with HTTP ${response.status}.`,
    );
  await response.body?.cancel();
  return { uploaded: true, objectKey, bytes: statSync(path).size };
}

function backupState(config) {
  try {
    return JSON.parse(
      readFileSync(join(config.backupDirectory, "status.json"), "utf8"),
    );
  } catch {
    return {};
  }
}

export async function operationsStatus(db, config) {
  if (db.dialect === "postgres") {
    let database;
    try {
      database = await db.health();
    } catch {
      database = { ok: false };
    }
    const maintenance = await db
      .prepare(
        "SELECT last_started_at,last_finished_at,last_result FROM job_leases WHERE name='maintenance'",
      )
      .get();
    const backup = await db
      .prepare(
        "SELECT last_finished_at,last_result FROM job_leases WHERE name='backup'",
      )
      .get();
    let backupResult;
    try {
      backupResult = JSON.parse(backup?.last_result || "null");
    } catch {
      backupResult = null;
    }
    return {
      database,
      storage: { checked: false, managed: true },
      backup: {
        enabled: Boolean(
          config.supabaseUrl &&
          config.supabaseServiceRoleKey &&
          config.backupEncryptionKey,
        ),
        managed: false,
        sameProvider: true,
        failed: backupResult?.failed === true,
        lastSuccessAt: backupResult?.uploaded ? backup?.last_finished_at : null,
        ageSeconds: backupResult?.uploaded
          ? Math.floor(
              (Date.now() - Date.parse(backup.last_finished_at)) / 1000,
            )
          : null,
        stale:
          !backupResult?.uploaded ||
          Date.now() - Date.parse(backup.last_finished_at) > 7200000,
        offHostConfigured: Boolean(
          config.supabaseUrl && config.supabaseServiceRoleKey,
        ),
        offHostStale:
          !backupResult?.uploaded ||
          Date.now() - Date.parse(backup.last_finished_at) > 7200000,
        verification: backupResult?.verified
          ? "encrypted_upload_download_verified"
          : "not_verified",
      },
      maintenance: maintenance || null,
      outbox: await db
        .prepare("SELECT state,COUNT(*) AS count FROM outbox GROUP BY state")
        .all(),
    };
  }

  let database;
  try {
    await db.prepare("SELECT 1").get();
    database = {
      ok: true,
      schemaVersion: (await db.prepare("PRAGMA user_version").get())
        .user_version,
    };
  } catch {
    database = { ok: false };
  }
  let storage = { checked: false };
  try {
    const disk = statfsSync(config.dataDir);
    storage = {
      checked: true,
      freeBytes: disk.bavail * disk.bsize,
      totalBytes: disk.blocks * disk.bsize,
    };
    storage.lowSpace = storage.freeBytes < 100 * 1024 * 1024;
  } catch {
    storage = { checked: false };
  }
  const state = backupState(config);
  const ageSeconds = state.lastSuccessAt
    ? Math.max(
        0,
        Math.floor((Date.now() - Date.parse(state.lastSuccessAt)) / 1000),
      )
    : null;
  return {
    database,
    storage,
    backup: {
      enabled: Boolean(config.backupsEnabled),
      offHostConfigured: Boolean(config.backupUpload),
      lastSuccessAt: state.lastSuccessAt || null,
      lastUploadAt: state.lastUploadAt || null,
      lastFailureAt: state.lastFailureAt || null,
      failed: Boolean(state.failed),
      ageSeconds,
      stale: Boolean(
        config.backupsEnabled &&
        (ageSeconds === null ||
          ageSeconds * 1000 > config.backupIntervalMs * 2),
      ),
      offHostStale: Boolean(
        config.backupUpload &&
        (!state.lastUploadAt ||
          Date.now() - Date.parse(state.lastUploadAt) >
            config.backupIntervalMs * 2),
      ),
    },
    outbox: await db
      .prepare("SELECT state,COUNT(*) AS count FROM outbox GROUP BY state")
      .all(),
  };
}

export function startOperations(config) {
  let timer, inFlight;
  let stopped = false;
  let state = backupState(config);
  const run = async () => {
    if (inFlight || stopped || !config.backupsEnabled) return;
    inFlight = (async () => {
      try {
        const destinationPath = join(
          config.backupDirectory,
          `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.enc`,
        );
        await createEncryptedBackup({
          databasePath: config.databasePath,
          destinationPath,
          key: config.backupEncryptionKey,
        });
        state = {
          ...state,
          lastSuccessAt: new Date().toISOString(),
          failed: false,
        };
        if (config.backupUpload) {
          await uploadEncryptedBackup(destinationPath, config.backupUpload);
          state.lastUploadAt = new Date().toISOString();
        }
        if (config.backupRetentionDays)
          await pruneLocalBackups(
            config.backupDirectory,
            config.backupRetentionDays,
          );
      } catch {
        state = {
          ...state,
          lastFailureAt: new Date().toISOString(),
          failed: true,
        };
        process.stderr.write(
          "Scheduled backup failed. Check storage, encryption configuration and off-host access.\n",
        );
      }
      try {
        await mkdir(config.backupDirectory, { recursive: true });
        await writeFile(
          join(config.backupDirectory, "status.json"),
          JSON.stringify(state),
          { mode: 0o600 },
        );
      } catch {
        process.stderr.write("Backup status could not be saved.\n");
      }
    })();
    try {
      await inFlight;
    } finally {
      inFlight = undefined;
    }
  };
  if (config.backupsEnabled) {
    timer = setInterval(run, config.backupIntervalMs);
    timer.unref();
    void run();
  }
  return {
    snapshot: () => ({ ...state }),
    async stop() {
      stopped = true;
      clearInterval(timer);
      await inFlight;
    },
  };
}

export async function pruneLocalBackups(
  directory,
  retentionDays,
  at = Date.now(),
) {
  if (!Number.isInteger(retentionDays) || retentionDays < 1)
    throw new Error("Invalid backup retention");
  const root = resolve(directory),
    cutoff = at - retentionDays * 86400000;
  let removed = 0;
  for (const name of await readdir(root)) {
    const match = name.match(
      /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)-[a-f0-9-]{36}\.enc$/,
    );
    if (!match) continue;
    const iso = match[1].replace(
      /T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/,
      "T$1:$2:$3.$4Z",
    );
    if (!(Date.parse(iso) < cutoff)) continue;
    const path = join(root, name);
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) continue;
    const handle = await open(path, "r");
    try {
      const header = Buffer.alloc(magic.length);
      await handle.read(header, 0, header.length, 0);
      if (!header.equals(magic)) continue;
    } finally {
      await handle.close();
    }
    await unlink(path);
    removed++;
  }
  return { removed };
}
