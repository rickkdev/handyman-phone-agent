import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { readFileSync } from "node:fs";

const schema = "buerohelfer";
const transactionContext = new AsyncLocalStorage();
const transactionLock = 726419503;
export const applicationTables = [
  "businesses",
  "sessions",
  "profiles",
  "profile_history",
  "callbacks",
  "blocks",
  "calls",
  "messages",
  "idempotency",
  "number_assignments",
  "whatsapp_links",
  "whatsapp_recipients",
  "link_codes",
  "pending_commands",
  "voice_consents",
  "onboarding_calls",
  "webhook_events",
  "outbox",
  "business_access",
  "invitations",
  "operator_audit",
  "call_metrics",
  "forwarding_checks",
  "operation_events",
  "idempotency_age",
  "delivery_preferences",
  "delivery_attempts",
  "delivery_receipts",
];
const tableNames = new Set([
  ...applicationTables,
  "app_schema",
  "rate_limits",
  "webhook_inbox",
  "job_leases",
]);

function safeInteger(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number))
    throw new Error(
      "PostgreSQL integer exceeds JavaScript's safe integer range.",
    );
  return number;
}
const types = new pg.TypeOverrides();
types.setTypeParser(20, safeInteger);

export function postgresSql(sql) {
  let parameter = 0;
  const protectedParts = [];
  let result = sql.replace(
    /'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\//g,
    (part) => `\u0000${protectedParts.push(part) - 1}\u0000`,
  );
  result = result
    .replace(/\?/g, () => `$${++parameter}`)
    .replace(/\bend\b/g, '"end"')
    .replace(/\bAS\s+([a-zA-Z_]\w*)/gi, (match, alias) =>
      /[a-z]/.test(alias) && /[A-Z]/.test(alias) ? `AS "${alias}"` : match,
    )
    .replace(
      /\b(FROM|JOIN|UPDATE|INTO|TABLE|REFERENCES)\s+([a-z_]\w*)(?![\w.])/gi,
      (match, keyword, table) =>
        tableNames.has(table) ? `${keyword} ${schema}."${table}"` : match,
    )
    .replace(
      /MAX\(COALESCE\(last_inbound_at,0\),excluded\.last_inbound_at\)/g,
      "GREATEST(COALESCE(delivery_preferences.last_inbound_at,0),excluded.last_inbound_at)",
    )
    .replace(/attempts=attempts\+1/g, "attempts=delivery_attempts.attempts+1");
  return result.replace(
    /\u0000(\d+)\u0000/g,
    (_, index) => protectedParts[Number(index)],
  );
}

export async function openPostgres(
  connectionString,
  { allowUnmigrated = false, max = 3 } = {},
) {
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const url = new URL(connectionString);
  const supabase =
    url.hostname.endsWith(".pooler.supabase.com") ||
    url.hostname.endsWith(".supabase.co");
  if (supabase) {
    for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey"])
      url.searchParams.delete(key);
  }
  const pool = new pg.Pool({
    connectionString: url.href,
    ...(supabase
      ? {
          ssl: {
            rejectUnauthorized: true,
            ca: readFileSync(
              new URL("../certs/supabase-ca.crt", import.meta.url),
              "utf8",
            ),
          },
        }
      : {}),
    max,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 10000,
    allowExitOnIdle: true,
    types,
    application_name: "buerohelfer",
  });
  pool.on("error", () => {
    process.stderr.write(
      "PostgreSQL idle connection failed. It will be replaced.\n",
    );
  });
  const db = {
    dialect: "postgres",
    pool,
    async query(sql, values = []) {
      const context = transactionContext.getStore();
      return (context?.db === db ? context.client : pool).query(
        postgresSql(sql),
        values,
      );
    },
    prepare(sql) {
      return {
        async get(...values) {
          return (await db.query(sql, values)).rows[0];
        },
        async all(...values) {
          return (await db.query(sql, values)).rows;
        },
        async run(...values) {
          const result = await db.query(sql, values);
          return { changes: result.rowCount };
        },
      };
    },
    async exec(sql) {
      if (/\b(?:BEGIN|COMMIT|ROLLBACK)\b/i.test(sql))
        throw new Error(
          "Use transaction(db, callback) for PostgreSQL transactions.",
        );
      return db.query(sql);
    },
    async health() {
      const result = await db
        .prepare(
          "SELECT version,source_version,source_digest,imported_at FROM app_schema WHERE id=1",
        )
        .get();
      if (result?.version !== 1 || !result.source_digest)
        throw new Error(
          "PostgreSQL database has not passed the application data migration.",
        );
      return {
        ok: true,
        schemaVersion: result.version,
        importedAt: result.imported_at,
      };
    },
    async close() {
      await pool.end();
    },
  };
  try {
    if (!allowUnmigrated) await db.health();
    else await pool.query("SELECT 1");
    return db;
  } catch (error) {
    await pool.end();
    throw error;
  }
}

export async function postgresTransaction(db, fn) {
  const existing = transactionContext.getStore();
  if (existing?.db === db) return fn();
  const client = await db.pool.connect();
  let began = false;
  try {
    await client.query("BEGIN");
    began = true;
    await client.query("SELECT pg_advisory_xact_lock($1)", [transactionLock]);
    const result = await transactionContext.run({ db, client }, fn);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (began) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
