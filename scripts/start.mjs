import { loadConfig } from "../src/config.mjs";
import { createApp } from "../src/server.mjs";

const config = loadConfig();
const app = createApp(config);
const url = await app.listen();
process.stdout.write(
  `Werkannahme lokal unter ${url}\nTelefonie und WhatsApp-Versand sind nicht verbunden.\n`,
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await app.close();
    process.exit(0);
  });
