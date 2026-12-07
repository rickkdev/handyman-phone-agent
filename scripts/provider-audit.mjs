import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const keys = new Set([
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_API_KEY_SID",
  "TWILIO_API_KEY_SECRET",
  "TWILIO_PHONE_NUMBER",
  "TWILIO_REGION",
  "VAPI_API_KEY",
  "VAPI_PHONE_NUMBER_ID",
]);
const source = resolve(
  process.env.REFERENCE_ENV_PATH || "../phone-agent-template/.env",
);

function loadAllowed() {
  const contents = readFileSync(source, "utf8");
  const allowed = {};
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^([A-Z_0-9]+)\s*=\s*(.*)$/);
    if (!match || !keys.has(match[1])) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    allowed[match[1]] = value;
  }
  return allowed;
}

async function getJSON(url, authorization) {
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(20000),
      redirect: "error",
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, status: response.status, data: await response.json() };
  } catch {
    return { ok: false, status: "network_error" };
  }
}

function boolean(value) {
  return value === true;
}
const before = createHash("sha256").update(readFileSync(source)).digest("hex");
const env = loadAllowed();
const missing = [
  "TWILIO_ACCOUNT_SID",
  "TWILIO_PHONE_NUMBER",
  "VAPI_API_KEY",
  "VAPI_PHONE_NUMBER_ID",
].filter((name) => !env[name]);
const report = {
  checkedAt: new Date().toISOString(),
  readOnly: true,
  missing,
  twilio: {},
  vapi: {},
  whatsapp: {},
};

if (
  env.TWILIO_ACCOUNT_SID &&
  (env.TWILIO_AUTH_TOKEN ||
    (env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET))
) {
  const username = env.TWILIO_AUTH_TOKEN
    ? env.TWILIO_ACCOUNT_SID
    : env.TWILIO_API_KEY_SID;
  const password = env.TWILIO_AUTH_TOKEN || env.TWILIO_API_KEY_SECRET;
  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  const accountResult = await getJSON(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}.json`,
    authorization,
  );
  report.twilio.accountHttpStatus = accountResult.status;
  if (accountResult.ok) {
    report.twilio.accountType = accountResult.data.type || "unknown";
    report.twilio.accountStatus = accountResult.data.status || "unknown";
  }
  const region =
    env.TWILIO_REGION &&
    /^[a-z]{2}\d$/.test(env.TWILIO_REGION) &&
    env.TWILIO_REGION !== "us1"
      ? `.${env.TWILIO_REGION}`
      : "";
  const numberPath = `/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/IncomingPhoneNumbers.json`;
  const query = new URLSearchParams({
    PhoneNumber: env.TWILIO_PHONE_NUMBER || "",
    PageSize: "100",
  });
  const numberResult = await getJSON(
    `https://api${region}.twilio.com${numberPath}?${query}`,
    authorization,
  );
  report.twilio.httpStatus = numberResult.status;
  if (numberResult.ok) {
    const numbers = numberResult.data.incoming_phone_numbers;
    const number = Array.isArray(numbers)
      ? numbers.find((item) => item.phone_number === env.TWILIO_PHONE_NUMBER)
      : null;
    report.twilio = {
      ...report.twilio,
      referenceNumberFound: !!number,
      provider: number ? "Twilio" : "unverified",
      numberingPlan: env.TWILIO_PHONE_NUMBER?.startsWith("+49")
        ? "DE"
        : env.TWILIO_PHONE_NUMBER?.startsWith("+1")
          ? "NANP"
          : "other_or_unknown",
      country: "not_asserted_without_country_metadata",
    };
    if (number) {
      report.twilio.capabilities = {
        voice: boolean(number.capabilities?.voice),
        sms: boolean(number.capabilities?.sms),
        mms: boolean(number.capabilities?.mms),
      };
      report.twilio.routing = {
        voiceWebhookConfigured: !!number.voice_url,
        sipTrunkConfigured: !!number.trunk_sid,
        voiceApplicationConfigured: !!number.voice_application_sid,
        smsWebhookConfigured: !!number.sms_url,
      };
      report.twilio.status = number.status || "unknown";
      report.twilio.numberType = "not_asserted";
      report.twilio.addressRequirements =
        number.address_requirements || "unknown";
      const lookup = await getJSON(
        `https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(env.TWILIO_PHONE_NUMBER)}`,
        authorization,
      );
      report.twilio.basicLookupHttpStatus = lookup.status;
      if (lookup.ok)
        report.twilio.country = lookup.data.country_code || "unknown";
      for (const [resource, label] of [
        ["Local", "local"],
        ["Mobile", "mobile"],
        ["TollFree", "toll_free"],
      ]) {
        const typeResult = await getJSON(
          `https://api${region}.twilio.com${numberPath.replace(".json", `/${resource}.json`)}?${query}`,
          authorization,
        );
        if (
          typeResult.ok &&
          Array.isArray(typeResult.data.incoming_phone_numbers) &&
          typeResult.data.incoming_phone_numbers.some(
            (item) => item.phone_number === env.TWILIO_PHONE_NUMBER,
          )
        )
          report.twilio.numberType = label;
      }
    }
  }
  const senderResult = await getJSON(
    "https://messaging.twilio.com/v2/Channels/Senders?Channel=whatsapp&PageSize=1000",
    authorization,
  );
  report.whatsapp.httpStatus = senderResult.status;
  if (senderResult.ok) {
    const senders = senderResult.data.senders;
    report.whatsapp.senderListShapeRecognized = Array.isArray(senders);
    if (Array.isArray(senders)) {
      const match = senders.find((item) =>
        [item.senderId, item.sender_id].includes(
          `whatsapp:${env.TWILIO_PHONE_NUMBER}`,
        ),
      );
      report.whatsapp.referenceNumberRegisteredInThisAccount = !!match;
      report.whatsapp.referenceSenderStatus = match?.status || "not_found";
      report.whatsapp.totalSendersInPage = senders.length;
      report.whatsapp.hasMorePages = !!(
        senderResult.data.meta?.next_page_url ||
        senderResult.data.meta?.nextPageUrl
      );
    }
  }
} else report.twilio.httpStatus = "missing_credentials";

if (env.VAPI_API_KEY && env.VAPI_PHONE_NUMBER_ID) {
  const result = await getJSON(
    `https://api.vapi.ai/phone-number/${encodeURIComponent(env.VAPI_PHONE_NUMBER_ID)}`,
    `Bearer ${env.VAPI_API_KEY}`,
  );
  report.vapi.httpStatus = result.status;
  if (result.ok) {
    report.vapi = {
      ...report.vapi,
      provider: result.data.provider || "unknown",
      matchesTwilioReferenceNumber:
        result.data.number === env.TWILIO_PHONE_NUMBER,
      serverConfigured: !!result.data.server?.url,
      assistantConfigured: !!result.data.assistantId,
      workflowConfigured: !!result.data.workflowId,
      squadConfigured: !!result.data.squadId,
    };
  }
} else report.vapi.httpStatus = "missing_credentials";

report.referenceEnvUnchanged =
  before === createHash("sha256").update(readFileSync(source)).digest("hex");
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
