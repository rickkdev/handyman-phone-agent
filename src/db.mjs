import { DatabaseSync } from "node:sqlite";

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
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
  return db;
}

export function transaction(db, fn) {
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
