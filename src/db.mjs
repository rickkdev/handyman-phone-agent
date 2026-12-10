import { DatabaseSync } from "node:sqlite";
import { AsyncLocalStorage } from "node:async_hooks";
import { openPostgres, postgresTransaction } from "./postgres.mjs";

function openSqliteDatabase(path) {
  const db = new DatabaseSync(path);
  const version = db.prepare("PRAGMA user_version").get().user_version;
  if (version > 2) {
    db.close();
    throw new Error("Database schema is newer than this application.");
  }
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;",
    );
    sqliteTransaction(db, () => {
      db.exec(`
    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_phone TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, phone_verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      csrf TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profiles (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), draft TEXT NOT NULL,
      approved TEXT, version INTEGER NOT NULL DEFAULT 1, approved_version INTEGER,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS profile_history (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      version INTEGER NOT NULL, profile TEXT NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(tenant_id,version)
    );
    CREATE TABLE IF NOT EXISTS callbacks (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      caller_name TEXT NOT NULL, caller_phone TEXT NOT NULL, reason TEXT NOT NULL,
      start TEXT NOT NULL, end TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('requested','confirmed','cancelled')),
      source TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS callback_tenant_time ON callbacks(tenant_id,start,end);
    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      start TEXT NOT NULL, end TEXT NOT NULL, reason TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      provider_id TEXT UNIQUE, caller_name TEXT NOT NULL, caller_phone TEXT NOT NULL,
      question TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}',
      source TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      direction TEXT NOT NULL CHECK(direction IN ('owner','assistant')), text TEXT NOT NULL,
      source TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS idempotency (
      tenant_id TEXT NOT NULL REFERENCES businesses(id), scope TEXT NOT NULL, key TEXT NOT NULL,
      request_hash TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY(tenant_id,scope,key)
    );
    CREATE TABLE IF NOT EXISTS number_assignments (
      provider_number_id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL REFERENCES businesses(id)
    );
    CREATE TABLE IF NOT EXISTS whatsapp_links (
      sender TEXT PRIMARY KEY, tenant_id TEXT NOT NULL UNIQUE REFERENCES businesses(id), linked_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS whatsapp_recipients (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), phone TEXT NOT NULL UNIQUE,
      verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS link_codes (
      code_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS pending_commands (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), command TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_consents (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), allowed INTEGER NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS onboarding_calls (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      consent_at TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_events (
      provider TEXT NOT NULL, event_id TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(provider,event_id)
    );
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      kind TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'blocked',
      detail TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
      if (version < 1) {
        db.exec(`
      CREATE TABLE business_access (
        tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),
        role TEXT NOT NULL DEFAULT 'owner' CHECK(role IN ('owner','operator')),
        status TEXT NOT NULL DEFAULT 'setup' CHECK(status IN ('setup','active','suspended')),
        owner_verified INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
      INSERT INTO business_access(tenant_id,updated_at) SELECT id,created_at FROM businesses;
      CREATE TABLE invitations (
        token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
        expires_at INTEGER NOT NULL, used_at TEXT, created_at TEXT NOT NULL
      );
      CREATE TABLE operator_audit (
        id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES businesses(id),
        tenant_id TEXT REFERENCES businesses(id), action TEXT NOT NULL, detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE call_metrics (
        call_id TEXT PRIMARY KEY REFERENCES calls(id),
        duration_seconds REAL, cost REAL, currency TEXT NOT NULL DEFAULT 'USD',
        ended_reason TEXT NOT NULL DEFAULT '', approved_version INTEGER,
        profile_snapshot TEXT, ended_at TEXT
      );
      CREATE TABLE forwarding_checks (
        tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),
        previous_settings TEXT NOT NULL, instructions TEXT NOT NULL,
        acceptance_at TEXT, rollback_at TEXT, updated_at TEXT NOT NULL
      );
      CREATE TABLE operation_events (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL,
        detail TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE idempotency_age (
        tenant_id TEXT NOT NULL, scope TEXT NOT NULL, key TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY(tenant_id,scope,key),
        FOREIGN KEY(tenant_id,scope,key) REFERENCES idempotency(tenant_id,scope,key) ON DELETE CASCADE
      );
      INSERT INTO idempotency_age SELECT tenant_id,scope,key,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM idempotency;
      PRAGMA user_version=1;
    `);
      }
      if (version < 2) {
        db.exec(`
      ALTER TABLE businesses ADD COLUMN owner_email TEXT;
      ALTER TABLE businesses ADD COLUMN clerk_user_id TEXT;
      CREATE UNIQUE INDEX businesses_owner_email ON businesses(owner_email) WHERE owner_email IS NOT NULL;
      CREATE UNIQUE INDEX businesses_clerk_user_id ON businesses(clerk_user_id) WHERE clerk_user_id IS NOT NULL;
      PRAGMA user_version=2;
    `);
      }
    });
    db.exec(`
      CREATE TABLE IF NOT EXISTS rate_limits (key_hash TEXT PRIMARY KEY, reset_at INTEGER NOT NULL, count INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS webhook_inbox (provider TEXT NOT NULL,event_id TEXT NOT NULL,digest TEXT NOT NULL,lease_token TEXT,lease_until INTEGER,completed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(provider,event_id));
      CREATE TABLE IF NOT EXISTS job_leases (name TEXT PRIMARY KEY,lease_token TEXT,lease_until INTEGER,last_started_at TEXT,last_finished_at TEXT,last_result TEXT);
    `);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function sqliteTransaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const sqliteContext = new AsyncLocalStorage();
const sqliteQueues = new WeakMap();

export async function openDatabase(path) {
  return /^postgres(?:ql)?:/.test(path)
    ? openPostgres(path)
    : openSqliteDatabase(path);
}

export async function transaction(db, fn) {
  if (db.dialect === "postgres") return postgresTransaction(db, fn);
  if (sqliteContext.getStore() === db) return fn();
  const previous = sqliteQueues.get(db) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  sqliteQueues.set(db, next);
  await previous;
  try {
    return await sqliteContext.run(db, async () => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
  } finally {
    release();
    if (sqliteQueues.get(db) === next) sqliteQueues.delete(db);
  }
}
