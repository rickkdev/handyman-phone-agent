import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

const credentialNames = [
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_API_KEY_SID",
  "TWILIO_API_KEY_SECRET",
  "VAPI_API_KEY",
  "ELEVENLABS_API_KEY",
  "ELEVENLABS_VOICE_ID",
];

export function loadCredentials(
  source = resolve("../phone-agent-template/.env"),
) {
  const credentials = {};
  const lines = existsSync(source)
    ? readFileSync(source, "utf8").split(/\r?\n/)
    : [];
  for (const name of credentialNames) {
    const line = lines.find((line) => line.startsWith(`${name}=`));
    if (line)
      credentials[name] = line
        .slice(name.length + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[name]) credentials[name] = process.env[name];
  }
  return credentials;
}

export function loadConfig() {
  const dataDir = resolve(process.env.APP_DATA_DIR || ".local");
  mkdirSync(dataDir, { recursive: true });
  const secretPath = resolve(dataDir, "webhook-secret");
  if (!existsSync(secretPath))
    writeFileSync(secretPath, randomBytes(32).toString("hex"), {
      mode: 0o600,
      flag: "wx",
    });
  return {
    dataDir,
    databasePath: resolve(dataDir, "app.sqlite"),
    port: Number(process.env.PORT || 8791),
    credentials: loadCredentials(process.env.REFERENCE_ENV_PATH),
    webhookSecret: readFileSync(secretPath, "utf8").trim(),
    publicOrigin: process.env.APP_PUBLIC_ORIGIN || "",
    whatsappEnabled: process.env.ENABLE_WHATSAPP_WEBHOOK === "1",
    whatsappSenderNumber: process.env.WHATSAPP_SENDER_NUMBER || "",
    production: process.env.NODE_ENV === "production",
  };
}
