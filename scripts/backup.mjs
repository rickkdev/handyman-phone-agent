import { loadConfig } from "../src/config.mjs";
import {
  createEncryptedBackup,
  uploadEncryptedBackup,
} from "../src/operations.mjs";
import { resolve } from "node:path";

try {
  const config = loadConfig();
  const destinationPath = process.argv[2];
  if (!destinationPath)
    throw new Error(
      "Usage: node scripts/backup.mjs <new-encrypted-backup-path>",
    );
  const result = await createEncryptedBackup({
    databasePath: config.databasePath,
    destinationPath: resolve(destinationPath),
    key: config.backupEncryptionKey,
  });
  if (config.backupUpload)
    await uploadEncryptedBackup(result.path, config.backupUpload);
  process.stdout.write(
    `Encrypted database backup completed. ${result.bytes} bytes. Off-host copy ${config.backupUpload ? "accepted" : "not configured"}.\n`,
  );
} catch (error) {
  process.stderr.write(`Backup failed. ${error.message}\n`);
  process.exitCode = 1;
}
