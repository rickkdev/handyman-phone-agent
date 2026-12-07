import { restoreEncryptedBackup } from "../src/operations.mjs";

try {
  const [backupPath, destinationPath] = process.argv.slice(2);
  if (!backupPath || !destinationPath)
    throw new Error(
      "Usage: node scripts/restore.mjs <encrypted-backup-path> <new-database-path>",
    );
  const result = await restoreEncryptedBackup({
    backupPath,
    destinationPath,
    key: process.env.BACKUP_ENCRYPTION_KEY || "",
  });
  process.stdout.write(
    `Restore completed into a new database. Integrity passed. Schema version ${result.schemaVersion}.\n`,
  );
} catch (error) {
  process.stderr.write(`Restore failed. ${error.message}\n`);
  process.exitCode = 1;
}
