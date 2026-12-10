import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, isAbsolute } from "node:path";
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";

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
  environment = process.env,
) {
  const credentials = {};
  const lines =
    source && existsSync(source)
      ? readFileSync(source, "utf8").split(/\r?\n/)
      : [];
  for (const name of credentialNames) {
    const line = lines.find((line) => line.startsWith(`${name}=`));
    if (line)
      credentials[name] = line
        .slice(name.length + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, "$2");
    if (environment[name]) credentials[name] = environment[name];
  }
  return credentials;
}

function integer(environment, name, fallback, min, max) {
  const value = Number(environment[name] || fallback);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  return value;
}

export function validateConfig(config) {
  if (config.production) {
    if (
      !config.databaseUrl &&
      (!config.explicitDataDirectory ||
        !isAbsolute(config.explicitDataDirectory))
    )
      throw new Error(
        "Production requires an absolute APP_DATA_DIR on persistent storage.",
      );
    if (!config.publicOrigin.startsWith("https://"))
      throw new Error("Production requires an HTTPS APP_PUBLIC_ORIGIN.");
    if (config.webhookSecret.length < 32)
      throw new Error(
        "Production requires WEBHOOK_SECRET of at least 32 characters.",
      );
  }
  if (config.publicOrigin) {
    let url;
    try {
      url = new URL(config.publicOrigin);
    } catch {
      throw new Error("APP_PUBLIC_ORIGIN must be a valid origin.");
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.origin !== config.publicOrigin
    )
      throw new Error(
        "APP_PUBLIC_ORIGIN must contain only scheme and host, without a path or credentials.",
      );
  }
  if (config.trustedProxyAddresses.some((address) => !isIP(address)))
    throw new Error(
      "TRUSTED_PROXY_ADDRESSES must contain explicit IP addresses.",
    );
  if (
    config.adminEmail &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.adminEmail)
  )
    throw new Error("ADMIN_EMAIL must be a valid email address.");
  if (Boolean(config.operatorPhone) !== Boolean(config.operatorPassword))
    throw new Error(
      "Set both OPERATOR_PHONE and OPERATOR_PASSWORD for operator bootstrap.",
    );
  if (config.operatorPhone && !/^\+[1-9]\d{7,14}$/.test(config.operatorPhone))
    throw new Error("OPERATOR_PHONE must use international telephone format.");
  if (config.operatorPassword && config.operatorPassword.length < 12)
    throw new Error("OPERATOR_PASSWORD must have at least 12 characters.");
  if (config.voiceEnabled && !config.credentials.VAPI_API_KEY)
    throw new Error("Enabled telephone webhooks require VAPI_API_KEY.");
  if (
    config.whatsappEnabled &&
    (!config.publicOrigin.startsWith("https://") ||
      !config.credentials.TWILIO_ACCOUNT_SID ||
      !config.credentials.TWILIO_AUTH_TOKEN ||
      !/^\+[1-9]\d{7,14}$/.test(config.whatsappSenderNumber))
  )
    throw new Error(
      "Enabled WhatsApp webhooks require HTTPS, account credentials and WHATSAPP_SENDER_NUMBER.",
    );
  if (config.deliveryEnabled && !config.whatsappEnabled)
    throw new Error(
      "ENABLE_WHATSAPP_DELIVERY requires ENABLE_WHATSAPP_WEBHOOK.",
    );
  if (
    config.backupsEnabled &&
    !/^[a-f0-9]{64}$/i.test(config.backupEncryptionKey)
  )
    throw new Error(
      "Enabled backups require BACKUP_ENCRYPTION_KEY containing 64 hexadecimal characters.",
    );
  if (config.backupUpload) {
    const upload = config.backupUpload;
    let endpoint;
    try {
      endpoint = new URL(upload.endpoint);
    } catch {
      throw new Error("BACKUP_S3_ENDPOINT must be a valid HTTPS origin.");
    }
    if (
      endpoint.protocol !== "https:" ||
      endpoint.origin !== upload.endpoint ||
      !upload.bucket ||
      !upload.region ||
      !upload.accessKeyId ||
      !upload.secretAccessKey
    )
      throw new Error(
        "S3 backups require HTTPS origin, bucket, region and scoped credentials.",
      );
    if (Boolean(config.clerkPublishableKey) !== Boolean(config.clerkSecretKey))
      throw new Error("Set both CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY.");
    if (
      config.clerkPublishableKey &&
      (!config.clerkPublishableKey.startsWith("pk_") ||
        !config.clerkSecretKey.startsWith("sk_"))
    )
      throw new Error("Clerk keys must be valid publishable and secret keys.");
  }
  return config;
}

export function loadConfig(environment = process.env) {
  const production = environment.NODE_ENV === "production";
  const dataDir = resolve(environment.APP_DATA_DIR || ".local");
  const uploadNames = [
    "BACKUP_S3_ENDPOINT",
    "BACKUP_S3_BUCKET",
    "BACKUP_S3_REGION",
    "BACKUP_S3_ACCESS_KEY_ID",
    "BACKUP_S3_SECRET_ACCESS_KEY",
  ];
  const config = validateConfig({
    production,
    serverless: environment.VERCEL === "1",
    deploymentOrigin: environment.VERCEL_URL ? `https://${environment.VERCEL_URL}` : "",
    databaseUrl: environment.DATABASE_URL || "",
    cronSecret: environment.CRON_SECRET || "",
    supabaseUrl: environment.SUPABASE_URL || "",
    supabaseServiceRoleKey: environment.SUPABASE_SERVICE_ROLE_KEY || "",
    explicitDataDirectory: environment.APP_DATA_DIR || "",
    dataDir,
    databasePath: environment.DATABASE_URL || resolve(dataDir, "app.sqlite"),
    host: environment.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
    port: integer(environment, "PORT", 8791, 0, 65535),
    credentials: loadCredentials(
      production ? null : environment.REFERENCE_ENV_PATH,
      environment,
    ),
    webhookSecret: environment.WEBHOOK_SECRET || "",
    publicOrigin: (environment.APP_PUBLIC_ORIGIN || "").replace(/\/$/, ""),
    trustedProxyAddresses: (environment.TRUSTED_PROXY_ADDRESSES || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    operatorPhone: environment.OPERATOR_PHONE || "",
    operatorPassword: environment.OPERATOR_PASSWORD || "",
    adminEmail: (environment.ADMIN_EMAIL || "").trim().toLowerCase(),
    clerkPublishableKey: environment.CLERK_PUBLISHABLE_KEY || "",
    clerkSecretKey: environment.CLERK_SECRET_KEY || "",
    clerkFrontendOrigin: environment.CLERK_PUBLISHABLE_KEY
      ? `https://${Buffer.from(
          environment.CLERK_PUBLISHABLE_KEY.split("_")[2] || "",
          "base64",
        )
          .toString("utf8")
          .replace(/\$$/, "")}`
      : "",
    privateEnrollment: true,
    enforceLifecycle: true,
    voiceEnabled: environment.ENABLE_VOICE_WEBHOOK === "1",
    whatsappEnabled: environment.ENABLE_WHATSAPP_WEBHOOK === "1",
    deliveryEnabled: environment.ENABLE_WHATSAPP_DELIVERY === "1",
    whatsappSenderNumber: environment.WHATSAPP_SENDER_NUMBER || "",
    whatsappTemplateSid: environment.WHATSAPP_SUMMARY_TEMPLATE_SID || "",
    whatsappTemplateApproved:
      environment.WHATSAPP_SUMMARY_TEMPLATE_APPROVED === "1",
    monitoringToken: environment.OPS_HEALTH_TOKEN || "",
    deliveryIntervalMs: integer(
      environment,
      "DELIVERY_INTERVAL_MS",
      5000,
      250,
      60000,
    ),
    maxCallDurationSeconds: integer(
      environment,
      "MAX_CALL_DURATION_SECONDS",
      600,
      60,
      1800,
    ),
    maxConcurrentCalls: integer(environment, "MAX_CONCURRENT_CALLS", 4, 1, 20),
    maxConcurrentCallsPerBusiness: integer(
      environment,
      "MAX_CONCURRENT_CALLS_PER_BUSINESS",
      2,
      1,
      20,
    ),
    backupsEnabled: environment.ENABLE_BACKUPS === "1",
    backupDirectory: resolve(
      environment.BACKUP_DIRECTORY || resolve(dataDir, "backups"),
    ),
    backupEncryptionKey: environment.BACKUP_ENCRYPTION_KEY || "",
    backupIntervalMs: integer(
      environment,
      "BACKUP_INTERVAL_MS",
      3600000,
      60000,
      86400000,
    ),
    backupRetentionDays: integer(
      environment,
      "BACKUP_RETENTION_DAYS",
      7,
      1,
      90,
    ),
    backupUpload: uploadNames.some((name) => environment[name])
      ? {
          endpoint: environment.BACKUP_S3_ENDPOINT || "",
          bucket: environment.BACKUP_S3_BUCKET || "",
          region: environment.BACKUP_S3_REGION || "",
          accessKeyId: environment.BACKUP_S3_ACCESS_KEY_ID || "",
          secretAccessKey: environment.BACKUP_S3_SECRET_ACCESS_KEY || "",
          prefix: environment.BACKUP_S3_PREFIX || "werkannahme",
        }
      : null,
  });
  if (config.serverless) {
    if (!config.databaseUrl || config.cronSecret.length < 32)
      throw new Error(
        "Serverless execution requires DATABASE_URL and CRON_SECRET of at least 32 characters.",
      );
    if (config.backupsEnabled)
      throw new Error(
        "Use managed PostgreSQL backups for serverless execution.",
      );
    return config;
  }
  mkdirSync(dataDir, { recursive: true });
  const secretPath = resolve(dataDir, "webhook-secret");
  if (!config.webhookSecret && !existsSync(secretPath))
    writeFileSync(secretPath, randomBytes(32).toString("hex"), {
      mode: 0o600,
      flag: "wx",
    });
  if (!config.webhookSecret)
    config.webhookSecret = readFileSync(secretPath, "utf8").trim();
  return config;
}
