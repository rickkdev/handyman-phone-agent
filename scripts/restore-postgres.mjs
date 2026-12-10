import { readFile, writeFile } from "node:fs/promises";
import { openPostgres } from "../src/postgres.mjs";
import {
  downloadPostgresBackup,
  restorePostgresBackup,
} from "../src/postgres-backup.mjs";

const args = process.argv.slice(2);
const value = (flag) => {
  const index = args.indexOf(flag);
  return index < 0 ? null : args[index + 1];
};
let db;
try {
  const backupPath = value("--backup");
  const objectKey = value("--object");
  if (Boolean(backupPath) === Boolean(objectKey))
    throw new Error(
      "Usage: node --env-file=<private-env> scripts/restore-postgres.mjs (--backup <encrypted-file> | --object <private-object-key>) [--report <path>]. DATABASE_URL must identify an empty destination.",
    );
  const bytes = backupPath
    ? await readFile(backupPath)
    : await downloadPostgresBackup(
        {
          supabaseUrl: process.env.SUPABASE_URL,
          supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        },
        objectKey,
      );
  db = await openPostgres(process.env.DATABASE_URL, {
    allowUnmigrated: true,
    max: 1,
  });
  const result = await restorePostgresBackup(
    db,
    bytes,
    process.env.BACKUP_ENCRYPTION_KEY,
  );
  const report = JSON.stringify(result, null, 2) + "\n";
  if (value("--report"))
    await writeFile(value("--report"), report, { mode: 0o600 });
  process.stdout.write(report);
} catch (error) {
  process.stderr.write(
    `PostgreSQL restore failed. ${error.code ? `Database error ${error.code}.` : error.message}\n`,
  );
  process.exitCode = 1;
} finally {
  if (db) await db.close();
}
