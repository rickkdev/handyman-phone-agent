CREATE SCHEMA IF NOT EXISTS buerohelfer;
REVOKE ALL ON SCHEMA buerohelfer FROM PUBLIC;
SET LOCAL search_path TO buerohelfer, pg_catalog;

CREATE TABLE businesses (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_phone TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, phone_verified BIGINT NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    , owner_email TEXT, clerk_user_id TEXT);

CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      csrf TEXT NOT NULL, expires_at BIGINT NOT NULL
    );

CREATE TABLE profiles (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), draft TEXT NOT NULL,
      approved TEXT, version BIGINT NOT NULL DEFAULT 1, approved_version BIGINT,
      updated_at TEXT NOT NULL
    );

CREATE TABLE profile_history (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      version BIGINT NOT NULL, profile TEXT NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(tenant_id,version)
    );

CREATE TABLE callbacks (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      caller_name TEXT NOT NULL, caller_phone TEXT NOT NULL, reason TEXT NOT NULL,
      start TEXT NOT NULL, "end" TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('requested','confirmed','cancelled')),
      source TEXT NOT NULL, created_at TEXT NOT NULL
    );

CREATE TABLE blocks (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      start TEXT NOT NULL, "end" TEXT NOT NULL, reason TEXT NOT NULL
    );

CREATE TABLE calls (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      provider_id TEXT UNIQUE, caller_name TEXT NOT NULL, caller_phone TEXT NOT NULL,
      question TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}',
      source TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
    );

CREATE TABLE messages (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      direction TEXT NOT NULL CHECK(direction IN ('owner','assistant')), text TEXT NOT NULL,
      source TEXT NOT NULL, created_at TEXT NOT NULL
    );

CREATE TABLE idempotency (
      tenant_id TEXT NOT NULL REFERENCES businesses(id), scope TEXT NOT NULL, key TEXT NOT NULL,
      request_hash TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY(tenant_id,scope,key)
    );

CREATE TABLE number_assignments (
      provider_number_id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL REFERENCES businesses(id)
    );

CREATE TABLE whatsapp_links (
      sender TEXT PRIMARY KEY, tenant_id TEXT NOT NULL UNIQUE REFERENCES businesses(id), linked_at TEXT NOT NULL
    );

CREATE TABLE link_codes (
      code_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      expires_at BIGINT NOT NULL, used BIGINT NOT NULL DEFAULT 0
    );

CREATE TABLE pending_commands (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), command TEXT NOT NULL, expires_at BIGINT NOT NULL
    );

CREATE TABLE voice_consents (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), allowed BIGINT NOT NULL, updated_at TEXT NOT NULL
    );

CREATE TABLE onboarding_calls (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      consent_at TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL
    );

CREATE TABLE webhook_events (
      provider TEXT NOT NULL, event_id TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(provider,event_id)
    );

CREATE TABLE outbox (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
      kind TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'blocked',
      detail TEXT NOT NULL, created_at TEXT NOT NULL
    );

CREATE TABLE business_access (
        tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),
        role TEXT NOT NULL DEFAULT 'owner' CHECK(role IN ('owner','operator')),
        status TEXT NOT NULL DEFAULT 'setup' CHECK(status IN ('setup','active','suspended')),
        owner_verified BIGINT NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

CREATE TABLE invitations (
        token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES businesses(id),
        expires_at BIGINT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
      );

CREATE TABLE operator_audit (
        id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES businesses(id),
        tenant_id TEXT REFERENCES businesses(id), action TEXT NOT NULL, detail TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

CREATE TABLE call_metrics (
        call_id TEXT PRIMARY KEY REFERENCES calls(id),
        duration_seconds DOUBLE PRECISION, cost DOUBLE PRECISION, currency TEXT NOT NULL DEFAULT 'USD',
        ended_reason TEXT NOT NULL DEFAULT '', approved_version BIGINT,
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

CREATE TABLE delivery_preferences (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),
      allowed BIGINT NOT NULL DEFAULT 0 CHECK(allowed IN (0,1)),
      consent_at BIGINT, revoked_at BIGINT, last_inbound_at BIGINT,
      updated_at BIGINT NOT NULL
    );

CREATE TABLE delivery_attempts (
      outbox_id TEXT PRIMARY KEY REFERENCES outbox(id) ON DELETE CASCADE,
      attempts BIGINT NOT NULL DEFAULT 0, next_attempt_at BIGINT NOT NULL DEFAULT 0,
      lease_token TEXT, lease_until BIGINT,
      provider_message_id TEXT UNIQUE, provider_status TEXT, last_error_code TEXT,
      updated_at BIGINT NOT NULL
    , recipient_address TEXT);

CREATE TABLE delivery_receipts (
      provider_message_id TEXT PRIMARY KEY, status TEXT NOT NULL, error_code TEXT,
      from_address TEXT NOT NULL, to_address TEXT NOT NULL,
      received_at BIGINT NOT NULL
    );

CREATE TABLE whatsapp_recipients (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id), phone TEXT NOT NULL UNIQUE,
      verified BIGINT NOT NULL DEFAULT 0 CHECK(verified IN (0,1))
    );

CREATE UNIQUE INDEX businesses_clerk_user_id ON businesses(clerk_user_id) WHERE clerk_user_id IS NOT NULL;
CREATE UNIQUE INDEX businesses_owner_email ON businesses(owner_email) WHERE owner_email IS NOT NULL;
CREATE INDEX callback_tenant_time ON callbacks(tenant_id,start,"end");
CREATE INDEX delivery_attempt_due ON delivery_attempts(next_attempt_at);

CREATE TABLE app_schema (
  id BIGINT PRIMARY KEY CHECK(id=1), version BIGINT NOT NULL,
  source_version BIGINT, source_digest TEXT, imported_at TEXT
);
INSERT INTO app_schema(id,version) VALUES(1,1);

CREATE TABLE rate_limits (
  key_hash TEXT PRIMARY KEY, reset_at BIGINT NOT NULL, count BIGINT NOT NULL
);
CREATE TABLE webhook_inbox (
  provider TEXT NOT NULL, event_id TEXT NOT NULL, digest TEXT NOT NULL,
  lease_token TEXT, lease_until BIGINT, completed BIGINT NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
  PRIMARY KEY(provider,event_id)
);
CREATE TABLE job_leases (
  name TEXT PRIMARY KEY, lease_token TEXT, lease_until BIGINT,
  last_started_at TEXT, last_finished_at TEXT, last_result TEXT
);
CREATE INDEX rate_limits_expiry ON rate_limits(reset_at);
CREATE INDEX webhook_inbox_expiry ON webhook_inbox(lease_until);

REVOKE ALL ON ALL TABLES IN SCHEMA buerohelfer FROM PUBLIC;
DO $permissions$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON SCHEMA buerohelfer FROM anon;
    REVOKE ALL ON ALL TABLES IN SCHEMA buerohelfer FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON SCHEMA buerohelfer FROM authenticated;
    REVOKE ALL ON ALL TABLES IN SCHEMA buerohelfer FROM authenticated;
  END IF;
END
$permissions$;
