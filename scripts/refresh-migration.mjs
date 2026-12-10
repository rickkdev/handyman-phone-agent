import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import {
  applicationTables,
  openPostgres,
  postgresTransaction,
} from "../src/postgres.mjs";

const [baselinePath, sourcePath] = process.argv.slice(2);
if (!baselinePath || !sourcePath)
  throw new Error(
    "Usage: node scripts/refresh-migration.mjs <imported-baseline.sqlite> <fresh-snapshot.sqlite>",
  );
const baseline = new DatabaseSync(baselinePath, { readOnly: true });
const source = new DatabaseSync(sourcePath, { readOnly: true });
const quote = (value) => `"${value.replaceAll('"', '""')}"`;
const canonical = (rows, columns) =>
  rows
    .map((row) =>
      JSON.stringify(
        Object.fromEntries(columns.map((column) => [column, row[column]])),
      ),
    )
    .sort();
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
let db;
try {
  baseline.exec("BEGIN");
  source.exec("BEGIN");
  for (const sqlite of [baseline, source]) {
    if (
      sqlite.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      sqlite.prepare("PRAGMA foreign_key_check").all().length
    )
      throw new Error("Source snapshot integrity failed.");
  }
  const inventory = (sqlite) =>
    sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((row) => row.name);
  const baselineTables = inventory(baseline),
    sourceTables = inventory(source);
  const allowedTables = [
    ...applicationTables,
    "rate_limits",
    "webhook_inbox",
    "job_leases",
  ];
  if (
    JSON.stringify(baselineTables) !== JSON.stringify(sourceTables) ||
    applicationTables.some((table) => !sourceTables.includes(table)) ||
    sourceTables.some((table) => !allowedTables.includes(table))
  )
    throw new Error(
      "Source table inventory differs from the supported imported baseline.",
    );
  const refreshTables = [
    ...applicationTables,
    ...sourceTables.filter((table) => !applicationTables.includes(table)),
  ];
  db = await openPostgres(process.env.DATABASE_URL);
  const result = await postgresTransaction(db, async () => {
    const tables = [];
    for (const table of refreshTables) {
      const columns = baseline
        .prepare(`PRAGMA table_info(${quote(table)})`)
        .all()
        .map((row) => row.name)
        .sort();
      const before = canonical(
        baseline.prepare(`SELECT * FROM ${quote(table)}`).all(),
        columns,
      );
      const after = canonical(
        source.prepare(`SELECT * FROM ${quote(table)}`).all(),
        columns,
      );
      const current = canonical(
        await db.prepare(`SELECT * FROM ${table}`).all(),
        columns,
      );
      if (JSON.stringify(before) !== JSON.stringify(current))
        throw new Error(
          `Target ${table} changed since the baseline. Reconcile hosted writes before refresh.`,
        );
      if (before.some((row) => !after.includes(row)))
        throw new Error(
          `Existing source ${table} records changed. This guarded refresh supports append-only changes.`,
        );
      const additions = after
        .filter((row) => !before.includes(row))
        .map((row) => JSON.parse(row));
      for (const row of additions) {
        await db
          .prepare(
            `INSERT INTO ${table}(${columns.map(quote).join(",")}) VALUES(${columns.map(() => "?").join(",")})`,
          )
          .run(...columns.map((column) => row[column]));
      }
      const verified = canonical(
        await db.prepare(`SELECT * FROM ${table}`).all(),
        columns,
      );
      if (JSON.stringify(after) !== JSON.stringify(verified))
        throw new Error(`Refreshed ${table} differs from source.`);
      tables.push({
        table,
        rows: after.length,
        added: additions.length,
        sha256: digest(after),
      });
    }
    const manifest = tables
      .map(({ table, rows, sha256 }) => ({ table, rows, sha256 }))
      .sort((a, b) => (a.table < b.table ? -1 : a.table > b.table ? 1 : 0));
    await db
      .prepare("UPDATE app_schema SET source_digest=?,imported_at=? WHERE id=1")
      .run(digest(manifest), new Date().toISOString());
    return {
      verified: true,
      tables,
      added: tables.reduce((sum, table) => sum + table.added, 0),
    };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  if (db) await db.close();
  baseline.close();
  source.close();
}
