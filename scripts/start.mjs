import { loadConfig } from "../src/config.mjs";
import { createApp } from "../src/server.mjs";
import { startOperations } from "../src/operations.mjs";

const config = loadConfig();
const app = await createApp(config);
const url = await app.listen();
const operations = startOperations(config);
process.stdout.write(
  `Werkannahme bereit unter ${config.publicOrigin || url}\nTelefon-Webhooks ${config.voiceEnabled ? "aktiviert" : "deaktiviert"}. WhatsApp-Versand ${config.deliveryEnabled ? "aktiviert" : "deaktiviert"}. Diese Einstellungen beweisen keine Anbieter-Verbindung.\n`,
);
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => {
      process.stderr.write(
        "Shutdown deadline reached. Pending operations recover on restart.\n",
      );
      process.exit(1);
    }, 35000);
    deadline.unref();
    try {
      await operations.stop();
      await app.close();
      clearTimeout(deadline);
      process.exitCode = 0;
    } catch {
      process.stderr.write("Shutdown failed.\n");
      process.exitCode = 1;
    }
  });
