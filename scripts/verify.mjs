import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const testFiles = readdirSync("tests").filter(name => name.endsWith(".test.mjs")).sort().map(name => `tests/${name}`);
const result = spawnSync(process.execPath, ["--test", ...testFiles], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status || 1);
process.stdout.write(
  "Lokale Kernabläufe, Mandantentrennung, Konflikte und signierte Webhook-Fixtures geprüft. Keine echten Telefonate oder WhatsApp-Nachrichten ausgelöst.\n",
);
