import { DatabaseSync } from "node:sqlite";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  applicationTables,
  openPostgres,
  postgresTransaction,
} from "../src/postgres.mjs";

const quote = (value) => `"${value.replaceAll('"', '""')}"`;
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const canonicalRows = (rows, columns) =>
  rows
    .map((row) =>
      JSON.stringify(
        Object.fromEntries(columns.map((column) => [column, row[column]])),
      ),
    )
    .sort();

export async function migratePostgres({
  sourcePath,
  connectionString,
  verifyOnly = false,
}) {
  const sqlite = new DatabaseSync(resolve(sourcePath), { readOnly: true });
  let db;
  try {
    sqlite.exec("BEGIN");
    const sourceVersion = sqlite
      .prepare("PRAGMA user_version")
      .get().user_version;
    if (sourceVersion !== 2)
      throw new Error("Source must use SQLite application schema version 2.");
    if (sqlite.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
      throw new Error("Source SQLite integrity check failed.");
    if (sqlite.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("Source SQLite contains broken foreign keys.");
    const actualTables = sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map(({ name }) => name);
    const optionalTables = new Set([
      "rate_limits",
      "webhook_inbox",
      "job_leases",
    ]);
    if (
      applicationTables.some((table) => !actualTables.includes(table)) ||
      actualTables.some(
        (table) =>
          !applicationTables.includes(table) && !optionalTables.has(table),
      )
    )
      throw new Error(
        "Source table inventory differs from the supported application schema.",
      );
    const sources = actualTables.map((table) => {
      const columns = sqlite
        .prepare(`PRAGMA table_info(${quote(table)})`)
        .all()
        .map(({ name }) => name)
        .sort();
      const rows = sqlite.prepare(`SELECT * FROM ${quote(table)}`).all();
      return {
        table,
        columns,
        rows,
        references: sqlite
          .prepare(`PRAGMA foreign_key_list(${quote(table)})`)
          .all(),
        sha256: digest(canonicalRows(rows, columns)),
      };
    });
    const manifest = sources.map(({ table, rows, sha256 }) => ({
      table,
      rows: rows.length,
      sha256,
    }));
    const sourceDigest = digest(manifest);
    db = await openPostgres(connectionString, {
      allowUnmigrated: true,
      max: 1,
    });
    return await postgresTransaction(db, async () => {
      const exists = (
        await db.query("SELECT to_regclass('buerohelfer.app_schema') AS name")
      ).rows[0].name;
      if (!exists) {
        if (verifyOnly)
          throw new Error("Target application schema does not exist.");
        const schemaSql = await readFile(
          new URL("../sql/postgres.sql", import.meta.url),
          "utf8",
        );
        await db.query(schemaSql);
      }
      const version = await db
        .prepare("SELECT * FROM app_schema WHERE id=1")
        .get();
      if (version?.version !== 1)
        throw new Error("Target schema version is unsupported.");
      if (!verifyOnly) {
        if (version.source_digest)
          throw new Error(
            "Target already contains a completed migration. Use --verify-only to compare it.",
          );
        for (const { table } of sources) {
          if (
            (
              await db
                .prepare(
                  `SELECT COUNT(*) AS count FROM buerohelfer.${quote(table)}`,
                )
                .get()
            ).count
          )
            throw new Error(
              "Target contains application data. Import refused without changing it.",
            );
        }
        const ordered = [];
        while (ordered.length < sources.length) {
          const next = sources.find(
            (source) =>
              !ordered.includes(source) &&
              source.references.every((reference) =>
                ordered.some((previous) => previous.table === reference.table),
              ),
          );
          if (!next)
            throw new Error(
              "Source foreign key dependency order cannot be resolved.",
            );
          ordered.push(next);
        }
        for (const { table, columns, rows } of ordered) {
          const statement = db.prepare(
            `INSERT INTO buerohelfer.${quote(table)} (${columns.map(quote).join(",")}) VALUES(${columns.map(() => "?").join(",")})`,
          );
          for (const row of rows)
            await statement.run(...columns.map((column) => row[column]));
        }
      } else if (version.source_digest !== sourceDigest) {
        throw new Error(
          "Target migration marker belongs to a different source snapshot.",
        );
      }
      const checks = [];
      for (const { table, columns, rows, sha256, references } of sources) {
        const target = await db
          .prepare(
            `SELECT ${columns.map(quote).join(",")} FROM buerohelfer.${quote(table)}`,
          )
          .all();
        const targetHash = digest(canonicalRows(target, columns));
        if (target.length !== rows.length || targetHash !== sha256)
          throw new Error(
            `Record verification failed for table ${table}. Transaction rolled back.`,
          );
        const groups = Map.groupBy(references, (reference) => reference.id);
        for (const group of groups.values()) {
          const ordered = group.toSorted((a, b) => a.seq - b.seq);
          const parent = ordered[0].table;
          const join = ordered
            .map(
              (reference) =>
                `child.${quote(reference.from)}=parent.${quote(reference.to)}`,
            )
            .join(" AND ");
          const present = ordered
            .map((reference) => `child.${quote(reference.from)} IS NOT NULL`)
            .join(" AND ");
          const orphanCount = (
            await db
              .prepare(
                `SELECT COUNT(*) AS count FROM buerohelfer.${quote(table)} child WHERE ${present} AND NOT EXISTS (SELECT 1 FROM buerohelfer.${quote(parent)} parent WHERE ${join})`,
              )
              .get()
          ).count;
          if (orphanCount)
            throw new Error(
              `Relationship verification failed for table ${table}.`,
            );
        }
        checks.push({
          table,
          sourceRows: rows.length,
          targetRows: target.length,
          sha256,
          matched: true,
          foreignKeysValid: true,
        });
      }
      const unvalidated = (
        await db.query(
          "SELECT COUNT(*) AS count FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='buerohelfer' AND c.contype='f' AND NOT c.convalidated",
        )
      ).rows[0].count;
      if (unvalidated)
        throw new Error("Target has unvalidated foreign key constraints.");
      if (!verifyOnly)
        await db
          .prepare(
            "UPDATE app_schema SET source_version=?,source_digest=?,imported_at=? WHERE id=1",
          )
          .run(sourceVersion, sourceDigest, new Date().toISOString());
      const target = (await db.query("SELECT current_database() AS database"))
        .rows[0].database;
      return {
        verified: true,
        verifyOnly,
        sourceVersion,
        targetVersion: 1,
        targetDatabase: target,
        sourceDigest,
        tables: checks,
      };
    });
  } finally {
    sqlite.exec("ROLLBACK");
    sqlite.close();
    if (db) await db.close();
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = process.argv.slice(2);
    const sourceIndex = args.indexOf("--source");
    const reportIndex = args.indexOf("--report");
    if (sourceIndex === -1 || !args[sourceIndex + 1])
      throw new Error(
        "Usage: node --env-file=.env scripts/migrate-postgres.mjs --source <sqlite-snapshot> [--verify-only] [--report <path>]",
      );
    const report = await migratePostgres({
      sourcePath: args[sourceIndex + 1],
      connectionString: process.env.DATABASE_URL,
      verifyOnly: args.includes("--verify-only"),
    });
    const output = JSON.stringify(report, null, 2) + "\n";
    if (reportIndex !== -1)
      await writeFile(args[reportIndex + 1], output, { mode: 0o600 });
    process.stdout.write(output);
  } catch (error) {
    const message = error.code
      ? `PostgreSQL operation failed with code ${error.code}.`
      : error.message;
    process.stderr.write(`Migration failed. ${message}\n`);
    process.exitCode = 1;
  }
}
