import { transaction } from "./db.mjs";
import { randomUUID } from "node:crypto";
import { fail, phone } from "./domain.mjs";

const serviceWindow = 24 * 60 * 60 * 1000;
const providerStatuses = new Set([
  "accepted",
  "queued",
  "sending",
  "sent",
  "delivered",
  "read",
  "failed",
  "undelivered",
]);
const statusRank = {
  provider_accepted: 0,
  accepted: 0,
  queued: 1,
  sending: 2,
  sent: 3,
  failed: 4,
  undelivered: 4,
  delivered: 5,
  read: 6,
};
const messageIdPattern = /^[A-Za-z0-9_-]{1,100}$/;
const channelAddressPattern = /^whatsapp:\+[1-9]\d{7,14}$/;

export async function initializeDelivery(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS delivery_preferences (
      tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),
      allowed INTEGER NOT NULL DEFAULT 0 CHECK(allowed IN (0,1)),
      consent_at INTEGER, revoked_at INTEGER, last_inbound_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS delivery_attempts (
      outbox_id TEXT PRIMARY KEY REFERENCES outbox(id) ON DELETE CASCADE,
      attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL DEFAULT 0,
      lease_token TEXT, lease_until INTEGER,
      provider_message_id TEXT UNIQUE, provider_status TEXT, last_error_code TEXT,
      recipient_address TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS delivery_receipts (
      provider_message_id TEXT PRIMARY KEY, status TEXT NOT NULL, error_code TEXT,
      from_address TEXT NOT NULL, to_address TEXT NOT NULL,
      received_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS delivery_attempt_due ON delivery_attempts(next_attempt_at);
  `);
  if (
    !(await db.prepare("PRAGMA table_info(delivery_attempts)").all()).some(
      (column) => column.name === "recipient_address",
    )
  )
    await db.exec(
      "ALTER TABLE delivery_attempts ADD COLUMN recipient_address TEXT",
    );
}

export async function recordInbound(db, tenantId, at = Date.now()) {
  await db
    .prepare(
      `INSERT INTO delivery_preferences(tenant_id,last_inbound_at,updated_at)
    VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET
    last_inbound_at=MAX(COALESCE(last_inbound_at,0),excluded.last_inbound_at),
    updated_at=excluded.updated_at`,
    )
    .run(tenantId, at, at);
}

export async function deliveryPreferences(db, tenantId, at = Date.now()) {
  const preference = await db
    .prepare("SELECT * FROM delivery_preferences WHERE tenant_id=?")
    .get(tenantId);
  return {
    allowed: preference?.allowed === 1,
    consentAt: preference?.consent_at ?? null,
    revokedAt: preference?.revoked_at ?? null,
    lastInboundAt: preference?.last_inbound_at ?? null,
    windowOpen:
      preference?.last_inbound_at != null &&
      preference.last_inbound_at <= at &&
      at - preference.last_inbound_at < serviceWindow,
  };
}

export async function preferencesFor(db, tenantId, at = Date.now()) {
  const preference = await deliveryPreferences(db, tenantId, at);
  return { ...preference, optedIn: preference.allowed };
}

export async function whatsappRecipient(db, tenantId) {
  return await db
    .prepare(
      `SELECT COALESCE(r.phone,b.owner_phone) AS phone,
    CASE WHEN r.phone IS NULL THEN b.phone_verified ELSE r.verified END AS verified
    FROM businesses b LEFT JOIN whatsapp_recipients r ON r.tenant_id=b.id WHERE b.id=?`,
    )
    .get(tenantId);
}

export async function changeWhatsappRecipient(db, tenantId, value) {
  return transaction(db, async () => {
    const recipient = phone(value);
    const current = await whatsappRecipient(db, tenantId);
    if (recipient === current.phone)
      return { phone: recipient, changed: false };
    const duplicate = await db
      .prepare(
        `SELECT b.id FROM businesses b
    LEFT JOIN whatsapp_recipients r ON r.tenant_id=b.id
    WHERE b.id<>? AND (b.owner_phone=? OR r.phone=?)`,
      )
      .get(tenantId, recipient, recipient);
    if (duplicate)
      fail(
        409,
        "Diese WhatsApp-Nummer ist bereits einem anderen Konto zugeordnet.",
      );
    if (
      await db
        .prepare(
          "SELECT id FROM outbox WHERE tenant_id=? AND kind IN ('summary','whatsapp_reply') AND state='sending'",
        )
        .get(tenantId)
    )
      fail(
        409,
        "Eine WhatsApp-Übergabe läuft. Bitte nach deren Abschluss die Nummer ändern.",
      );
    const link = await db
      .prepare("SELECT sender FROM whatsapp_links WHERE tenant_id=?")
      .get(tenantId);
    if (current.verified === 1 && link?.sender === `whatsapp:${current.phone}`)
      await db
        .prepare(
          `UPDATE delivery_attempts SET recipient_address=? WHERE recipient_address IS NULL
      AND (attempts>0 OR provider_message_id IS NOT NULL)
      AND outbox_id IN (SELECT id FROM outbox WHERE tenant_id=?)`,
        )
        .run(link.sender, tenantId);
    await db
      .prepare(
        `INSERT INTO whatsapp_recipients VALUES(?,?,0)
    ON CONFLICT(tenant_id) DO UPDATE SET phone=excluded.phone,verified=0`,
      )
      .run(tenantId, recipient);
    await db
      .prepare("DELETE FROM whatsapp_links WHERE tenant_id=?")
      .run(tenantId);
    await db.prepare("DELETE FROM link_codes WHERE tenant_id=?").run(tenantId);
    await db
      .prepare("DELETE FROM delivery_preferences WHERE tenant_id=?")
      .run(tenantId);
    await db
      .prepare("DELETE FROM voice_consents WHERE tenant_id=?")
      .run(tenantId);
    await db
      .prepare("DELETE FROM pending_commands WHERE tenant_id=?")
      .run(tenantId);
    await db
      .prepare(
        `UPDATE outbox SET state='suppressed',detail=? WHERE tenant_id=?
    AND kind IN ('summary','whatsapp_reply') AND state IN ('blocked','ready','retry','failed','undelivered')`,
      )
      .run(
        "Empfängernummer geändert. Alter Auftrag wird nicht erneut versendet.",
        tenantId,
      );
    return { phone: recipient, changed: true };
  });
}

export async function handleConsent(db, tenantId, text, at = Date.now()) {
  return transaction(db, async () => {
    const command =
      typeof text === "string" ? text.trim().toLocaleLowerCase("de-DE") : "";
    if (["benachrichtigungen erlauben", "start"].includes(command)) {
      await db
        .prepare(
          `INSERT INTO delivery_preferences(tenant_id,allowed,consent_at,updated_at)
      VALUES(?,1,?,?) ON CONFLICT(tenant_id) DO UPDATE SET
      allowed=1,consent_at=excluded.consent_at,updated_at=excluded.updated_at`,
        )
        .run(tenantId, at, at);
      return {
        reply:
          "WhatsApp-Benachrichtigungen sind erlaubt. Senden Sie STOP, um sie zu stoppen. Anrufdetails bleiben im geschützten Dashboard.",
      };
    }
    if (["stop", "stopp", "benachrichtigungen stoppen"].includes(command)) {
      await db
        .prepare(
          `INSERT INTO delivery_preferences(tenant_id,allowed,revoked_at,updated_at)
      VALUES(?,0,?,?) ON CONFLICT(tenant_id) DO UPDATE SET
      allowed=0,revoked_at=excluded.revoked_at,updated_at=excluded.updated_at`,
        )
        .run(tenantId, at, at);
      await db
        .prepare(
          `UPDATE outbox SET state='suppressed',detail=? WHERE tenant_id=?
      AND kind='summary' AND state IN ('blocked','ready','retry')`,
        )
        .run(
          "Benachrichtigung nach Widerruf unterdrückt. Kein automatischer Neuversand.",
          tenantId,
        );
      return {
        reply:
          "WhatsApp-Benachrichtigungen sind gestoppt. Gespeicherte Anrufe bleiben im Dashboard. Mit „Benachrichtigungen erlauben“ können Sie neue Benachrichtigungen erlauben.",
      };
    }
    if (command === "benachrichtigungen") {
      return {
        reply: (await deliveryPreferences(db, tenantId, at)).allowed
          ? "WhatsApp-Benachrichtigungen sind erlaubt. STOP stoppt neue Benachrichtigungen."
          : "WhatsApp-Benachrichtigungen sind nicht erlaubt. Senden Sie „Benachrichtigungen erlauben“, um zuzustimmen.",
      };
    }
    return null;
  });
}

function safeCode(value) {
  return /^\d{1,8}$/.test(String(value ?? "")) ? String(value) : null;
}

function advances(current, next) {
  return statusRank[next] > (statusRank[current] ?? -1);
}

async function receiptMatches(db, item, receipt) {
  const attempt = await db
    .prepare(
      "SELECT recipient_address FROM delivery_attempts WHERE outbox_id=?",
    )
    .get(item.id);
  if (attempt?.recipient_address)
    return receipt.to_address === attempt.recipient_address;
  const recipient = await whatsappRecipient(db, item.tenant_id);
  const link = await db
    .prepare("SELECT sender FROM whatsapp_links WHERE tenant_id=?")
    .get(item.tenant_id);
  return (
    recipient?.verified === 1 &&
    link?.sender === `whatsapp:${recipient.phone}` &&
    receipt.to_address === link.sender
  );
}

async function applyReceipt(db, item, receipt, at) {
  if (
    !(await receiptMatches(db, item, receipt)) ||
    !advances(item.state, receipt.status)
  )
    return false;
  await db
    .prepare("UPDATE outbox SET state=?,detail=? WHERE id=?")
    .run(
      receipt.status,
      receipt.error_code
        ? `Anbieterfehler ${receipt.error_code}.`
        : "Zustellstatus vom signaturgeprüften Anbieter.",
      item.id,
    );
  await db
    .prepare(
      `UPDATE delivery_attempts SET provider_status=?,last_error_code=?,updated_at=?
    WHERE outbox_id=?`,
    )
    .run(receipt.status, receipt.error_code, at, item.id);
  return true;
}

export async function deliveryStatus(db, params, at = Date.now()) {
  return transaction(db, async () => {
    const messageId = params.MessageSid;
    const status = params.MessageStatus;
    if (typeof messageId !== "string" || !messageIdPattern.test(messageId))
      fail(400, "Ungültige Nachrichten-ID.");
    if (!providerStatuses.has(status)) fail(400, "Unbekannter Zustellstatus.");
    if (
      !channelAddressPattern.test(params.From || "") ||
      !channelAddressPattern.test(params.To || "")
    )
      fail(400, "Ungültige WhatsApp-Zustelladressen.");
    const attempt = await db
      .prepare(
        "SELECT recipient_address FROM delivery_attempts WHERE provider_message_id=?",
      )
      .get(messageId);
    if (attempt?.recipient_address && attempt.recipient_address !== params.To)
      fail(
        403,
        "Die Zustelladresse stimmt nicht mit dem ursprünglichen Auftrag überein.",
      );
    const previous = await db
      .prepare("SELECT * FROM delivery_receipts WHERE provider_message_id=?")
      .get(messageId);
    if (
      previous &&
      (previous.from_address !== params.From ||
        previous.to_address !== params.To)
    )
      fail(403, "Die Zustelladressen stimmen nicht überein.");
    if (!previous || advances(previous.status, status)) {
      await db
        .prepare(
          `INSERT INTO delivery_receipts VALUES(?,?,?,?,?,?)
      ON CONFLICT(provider_message_id) DO UPDATE SET status=excluded.status,
      error_code=excluded.error_code,received_at=excluded.received_at`,
        )
        .run(
          messageId,
          status,
          safeCode(params.ErrorCode),
          params.From,
          params.To,
          at,
        );
    }
    const item = await db
      .prepare(
        `SELECT o.* FROM outbox o JOIN delivery_attempts a ON a.outbox_id=o.id
    WHERE a.provider_message_id=?`,
      )
      .get(messageId);
    if (!item) return { accepted: true, matched: false };
    const receipt = await db
      .prepare("SELECT * FROM delivery_receipts WHERE provider_message_id=?")
      .get(messageId);
    return {
      accepted: true,
      matched:
        (await applyReceipt(db, item, receipt, at)) ||
        (await receiptMatches(db, item, receipt)),
    };
  });
}

async function updateWaiting(db, id, state, detail, at = Date.now()) {
  await db
    .prepare(
      `UPDATE outbox SET state=?,detail=? WHERE id=?
    AND state IN ('blocked','ready','retry')`,
    )
    .run(state, detail, id);
  if (state === "blocked")
    await db
      .prepare(
        `INSERT INTO delivery_attempts(outbox_id,updated_at) VALUES(?,?)
    ON CONFLICT(outbox_id) DO UPDATE SET updated_at=excluded.updated_at`,
      )
      .run(id, at);
}

async function outgoingMessage(db, config, item, at) {
  const recipient = await whatsappRecipient(db, item.tenant_id);
  const link = await db
    .prepare("SELECT sender FROM whatsapp_links WHERE tenant_id=?")
    .get(item.tenant_id);
  if (
    !link ||
    recipient?.verified !== 1 ||
    link.sender !== `whatsapp:${recipient.phone}`
  )
    return { blocked: "Verifizierte WhatsApp-Inhaberverknüpfung fehlt." };
  const preference = await deliveryPreferences(db, item.tenant_id, at);
  let payload;
  try {
    payload = JSON.parse(item.payload);
  } catch {
    return { failed: "Ungültiger Zustellauftrag." };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    return { failed: "Ungültiger Zustellauftrag." };
  const dashboardUrl = `${config.publicOrigin.replace(/\/$/, "")}/#calls`;
  const fields = {
    To: link.sender,
    From: `whatsapp:${config.whatsappSenderNumber}`,
    StatusCallback: `${config.publicOrigin.replace(/\/$/, "")}/webhooks/whatsapp/status`,
  };
  if (item.kind === "summary") {
    const call = await db
      .prepare(
        "SELECT source FROM calls WHERE tenant_id=? AND (id=? OR provider_id=?)",
      )
      .get(
        item.tenant_id,
        String(payload.callId || ""),
        String(payload.callId || ""),
      );
    if (!call)
      return {
        failed:
          "Der Anruf des Zustellauftrags ist diesem Betrieb nicht zugeordnet.",
      };
    if (call.source !== "vapi")
      return {
        suppressed: "Simulierter Anruf. Keine echte WhatsApp-Benachrichtigung.",
      };
    const lifecycleTable = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='business_access'",
      )
      .get();
    if (lifecycleTable) {
      const access = await db
        .prepare("SELECT status FROM business_access WHERE tenant_id=?")
        .get(item.tenant_id);
      if (access?.status !== "active")
        return {
          blocked:
            "Der Betrieb ist nicht aktiv. Anrufbenachrichtigung bleibt gespeichert.",
        };
    }
    if (!preference.allowed)
      return {
        blocked:
          "WhatsApp-Benachrichtigungen benötigen die ausdrückliche Zustimmung des Inhabers.",
      };
    if (!preference.windowOpen) {
      if (
        !/^HX[a-fA-F0-9]{32}$/.test(config.whatsappTemplateSid || "") ||
        config.whatsappTemplateApproved !== true
      )
        return {
          blocked:
            "Das 24-Stunden-Fenster ist geschlossen. Eine freigegebene Benachrichtigungsvorlage fehlt.",
        };
      return {
        fields: {
          ...fields,
          ContentSid: config.whatsappTemplateSid,
          ContentVariables: JSON.stringify({ 1: dashboardUrl }),
        },
      };
    }
    return {
      fields: {
        ...fields,
        Body: `Eine neue Anrufnotiz liegt im geschützten Dashboard bereit: ${dashboardUrl}`,
      },
    };
  }
  if (payload.sender !== link.sender)
    return {
      failed:
        "Empfänger des Auftrags stimmt nicht mit dem verifizierten Inhaber überein.",
    };
  if (!preference.windowOpen)
    return {
      blocked:
        "Antwort wartet auf eine neue WhatsApp-Nachricht des Inhabers. Das 24-Stunden-Fenster ist geschlossen.",
    };
  if (
    typeof payload.text !== "string" ||
    !payload.text.trim() ||
    payload.text.length > 24000
  )
    return { failed: "Antwort fehlt oder überschreitet die Nachrichtenlänge." };
  if (payload.text.length > 1600) return { split: payload };
  return { fields: { ...fields, Body: payload.text } };
}

async function splitReply(db, item, payload, at) {
  const parts = [];
  let remaining = payload.text;
  while (remaining.length) {
    let length = Math.min(1500, remaining.length);
    if (
      length < remaining.length &&
      /[\uD800-\uDBFF]/.test(remaining[length - 1])
    )
      length--;
    parts.push(remaining.slice(0, length));
    remaining = remaining.slice(length);
  }
  return transaction(db, async () => {
    const changed = await db
      .prepare(
        `UPDATE outbox SET state='split',detail=? WHERE id=?
      AND state IN ('blocked','ready','retry')`,
      )
      .run(
        `Antwort in ${parts.length} kurze WhatsApp-Nachrichten aufgeteilt.`,
        item.id,
      );
    if (changed.changes)
      for (const [index, part] of parts.entries()) {
        await db
          .prepare(
            "INSERT INTO outbox(id,tenant_id,kind,payload,state,detail,created_at) VALUES(?,?,?,?,?,?,?)",
          )
          .run(
            randomUUID(),
            item.tenant_id,
            "whatsapp_reply",
            JSON.stringify({
              sender: payload.sender,
              text: `(${index + 1}/${parts.length}) ${part}`,
              parentId: item.id,
            }),
            "ready",
            "Teil einer langen Inhaberantwort. Noch nicht versendet.",
            new Date(at + index).toISOString(),
          );
      }
  });
}

async function claim(db, item, at, leaseMs, recipientAddress) {
  return transaction(db, async () => {
    const changed = await db
      .prepare(
        `UPDATE outbox SET state='sending',detail=? WHERE id=?
      AND state IN ('blocked','ready','retry')`,
      )
      .run(
        "Übergabe an WhatsApp läuft. Zustellung noch nicht bestätigt.",
        item.id,
      );
    if (!changed.changes) {
      return null;
    }
    const token = randomUUID();
    await db
      .prepare(
        `INSERT INTO delivery_attempts(outbox_id,attempts,lease_token,lease_until,recipient_address,updated_at)
      VALUES(?,1,?,?,?,?) ON CONFLICT(outbox_id) DO UPDATE SET attempts=attempts+1,
      lease_token=excluded.lease_token,lease_until=excluded.lease_until,
      recipient_address=excluded.recipient_address,updated_at=excluded.updated_at`,
      )
      .run(item.id, token, at + leaseMs, recipientAddress, at);
    const attempt = await db
      .prepare("SELECT * FROM delivery_attempts WHERE outbox_id=?")
      .get(item.id);
    return attempt;
  });
}

async function finish(
  db,
  item,
  attempt,
  state,
  detail,
  at,
  errorCode = null,
  nextAttemptAt = 0,
) {
  return transaction(db, async () => {
    const current = await db
      .prepare("SELECT * FROM delivery_attempts WHERE outbox_id=?")
      .get(item.id);
    if (current.lease_token !== attempt.lease_token) return;
    await db
      .prepare(
        "UPDATE outbox SET state=?,detail=? WHERE id=? AND state IN ('sending','uncertain')",
      )
      .run(state, detail, item.id);
    await db
      .prepare(
        `UPDATE delivery_attempts SET lease_token=NULL,lease_until=NULL,
    last_error_code=?,next_attempt_at=?,updated_at=? WHERE outbox_id=?`,
      )
      .run(errorCode, nextAttemptAt, at, item.id);
  });
}

async function providerAccepted(db, item, attempt, result, at) {
  return transaction(db, async () => {
    const current = await db
      .prepare("SELECT * FROM delivery_attempts WHERE outbox_id=?")
      .get(item.id);
    if (current.lease_token !== attempt.lease_token) {
      return;
    }
    await db
      .prepare(
        `UPDATE delivery_attempts SET provider_message_id=?,provider_status=?,
      lease_token=NULL,lease_until=NULL,last_error_code=NULL,updated_at=? WHERE outbox_id=?`,
      )
      .run(
        result.sid,
        providerStatuses.has(result.status) ? result.status : "accepted",
        at,
        item.id,
      );
    await db
      .prepare(
        "UPDATE outbox SET state='provider_accepted',detail=? WHERE id=?",
      )
      .run(
        "WhatsApp-Anbieter hat den Auftrag angenommen. Zustellung noch nicht bestätigt.",
        item.id,
      );
    const receipt = await db
      .prepare("SELECT * FROM delivery_receipts WHERE provider_message_id=?")
      .get(result.sid);
    if (receipt)
      await applyReceipt(
        db,
        { ...item, state: "provider_accepted" },
        receipt,
        at,
      );
  });
}

function deliveryConfiguration(config) {
  const credentials = config.credentials || {};
  const username = credentials.TWILIO_AUTH_TOKEN
    ? credentials.TWILIO_ACCOUNT_SID
    : credentials.TWILIO_API_KEY_SID;
  const password =
    credentials.TWILIO_AUTH_TOKEN || credentials.TWILIO_API_KEY_SECRET;
  let origin;
  try {
    origin = new URL(config.publicOrigin);
  } catch {
    return null;
  }
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    !/^\+[1-9]\d{7,14}$/.test(config.whatsappSenderNumber || "") ||
    !/^AC[a-fA-F0-9]{32}$/.test(credentials.TWILIO_ACCOUNT_SID || "") ||
    !username ||
    !password
  )
    return null;
  return {
    accountSid: credentials.TWILIO_ACCOUNT_SID,
    authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
  };
}

export async function processDeliveries(
  db,
  config,
  { fetchImpl = fetch, now = Date.now } = {},
) {
  const stats = {
    inspected: 0,
    attempted: 0,
    accepted: 0,
    retried: 0,
    failed: 0,
    uncertain: 0,
    blocked: 0,
  };
  if (config.deliveryEnabled !== true) return { ...stats, disabled: true };
  const at = now();
  const expired = await db
    .prepare(
      `UPDATE outbox SET state='uncertain',detail=? WHERE state='sending'
    AND id IN (SELECT outbox_id FROM delivery_attempts WHERE lease_until<=? AND provider_message_id IS NULL)`,
    )
    .run(
      "Versand nach Prozessabbruch unklar. Vor einem Neuversand beim Anbieter prüfen.",
      at,
    );
  stats.uncertain += expired.changes;
  const provider = deliveryConfiguration(config);
  const items = await db
    .prepare(
      `SELECT o.* FROM outbox o LEFT JOIN delivery_attempts a ON a.outbox_id=o.id
    WHERE o.kind IN ('summary','whatsapp_reply') AND o.state IN ('blocked','ready','retry')
    AND COALESCE(a.next_attempt_at,0)<=? ORDER BY COALESCE(a.updated_at,0),o.created_at,o.id LIMIT ?`,
    )
    .all(at, Math.max(1, Math.min(100, config.deliveryBatchSize || 20)));
  for (const item of items) {
    if (config.deliveryEnabled !== true) break;
    stats.inspected++;
    if (!provider) {
      await updateWaiting(
        db,
        item.id,
        "blocked",
        "WhatsApp-Versandkonfiguration fehlt oder ist ungültig.",
        now(),
      );
      stats.blocked++;
      continue;
    }
    const outgoing = await outgoingMessage(db, config, item, now());
    if (outgoing.split) {
      await splitReply(db, item, outgoing.split, now());
      continue;
    }
    if (outgoing.blocked || outgoing.failed || outgoing.suppressed) {
      await updateWaiting(
        db,
        item.id,
        outgoing.suppressed
          ? "suppressed"
          : outgoing.failed
            ? "failed"
            : "blocked",
        outgoing.suppressed || outgoing.failed || outgoing.blocked,
        now(),
      );
      stats[outgoing.failed ? "failed" : "blocked"]++;
      continue;
    }
    const attempt = await claim(db, item, now(), 60000, outgoing.fields.To);
    if (!attempt) continue;
    stats.attempted++;
    try {
      const response = await fetchImpl(
        `https://api.twilio.com/2010-04-01/Accounts/${provider.accountSid}/Messages.json`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          headers: {
            Authorization: provider.authorization,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams(outgoing.fields),
        },
      );
      let result;
      try {
        result = await response.json();
      } catch {
        result = {};
      }
      if (response.ok) {
        if (
          typeof result.sid !== "string" ||
          !messageIdPattern.test(result.sid) ||
          (result.to && result.to !== outgoing.fields.To) ||
          (result.from && result.from !== outgoing.fields.From)
        ) {
          await finish(
            db,
            item,
            attempt,
            "uncertain",
            "Anbieterannahme ohne verlässlich zuordenbare Nachrichten-ID. Beim Anbieter prüfen.",
            now(),
          );
          stats.uncertain++;
          continue;
        }
        await providerAccepted(db, item, attempt, result, now());
        stats.accepted++;
      } else if (response.status === 429) {
        const code = safeCode(result.code);
        const exhausted = attempt.attempts >= 5;
        const delay = Math.min(300000, 1000 * 2 ** (attempt.attempts - 1));
        await finish(
          db,
          item,
          attempt,
          exhausted ? "failed" : "retry",
          exhausted
            ? "WhatsApp-Ratenlimit nach fünf Versuchen. Manuelle Prüfung erforderlich."
            : "WhatsApp-Ratenlimit. Begrenzter erneuter Versuch vorgesehen.",
          now(),
          code,
          now() + delay,
        );
        stats[exhausted ? "failed" : "retried"]++;
      } else if (response.status >= 500) {
        await finish(
          db,
          item,
          attempt,
          "uncertain",
          "Anbieterfehler mit unklarem Versand. Kein automatischer Neuversand.",
          now(),
          safeCode(result.code),
        );
        stats.uncertain++;
      } else {
        const code = safeCode(result.code);
        await finish(
          db,
          item,
          attempt,
          "failed",
          code
            ? `WhatsApp-Anbieter hat den Auftrag abgewiesen. Fehler ${code}.`
            : `WhatsApp-Anbieter hat den Auftrag abgewiesen. HTTP ${response.status}.`,
          now(),
          code,
        );
        stats.failed++;
      }
    } catch {
      await finish(
        db,
        item,
        attempt,
        "uncertain",
        "Versand nach Verbindungsfehler unklar. Kein automatischer Neuversand; beim Anbieter prüfen.",
        now(),
      );
      stats.uncertain++;
    }
  }
  return stats;
}

export async function resolveUncertain(
  db,
  tenantId,
  outboxId,
  input,
  at = Date.now(),
) {
  return transaction(db, async () => {
    const item = await db
      .prepare("SELECT * FROM outbox WHERE id=? AND tenant_id=?")
      .get(outboxId, tenantId);
    if (!item) fail(404, "Zustellauftrag nicht gefunden.");
    if (item.state !== "uncertain")
      fail(409, "Nur unklare Versandaufträge benötigen diese Prüfung.");
    if (input?.abandon === true && !input.providerMessageId) {
      await db
        .prepare("UPDATE outbox SET state='abandoned',detail=? WHERE id=?")
        .run(
          "Operator hat den unklaren Auftrag ohne erneuten Versand geschlossen.",
          outboxId,
        );
      await db
        .prepare(
          "UPDATE delivery_attempts SET lease_token=NULL,lease_until=NULL,updated_at=? WHERE outbox_id=?",
        )
        .run(at, outboxId);
      return { state: "abandoned" };
    }
    if (
      typeof input?.providerMessageId !== "string" ||
      !messageIdPattern.test(input.providerMessageId)
    )
      fail(
        400,
        "Geprüfte Anbieter-Nachrichten-ID oder ausdrückliches Schließen erforderlich.",
      );
    const receipt = await db
      .prepare("SELECT * FROM delivery_receipts WHERE provider_message_id=?")
      .get(input.providerMessageId);
    if (!receipt || !(await receiptMatches(db, item, receipt)))
      fail(
        409,
        "Für diese Nachrichten-ID fehlt ein signaturgeprüfter Zustellbeleg an den richtigen Inhaber.",
      );
    const assigned = await db
      .prepare(
        "SELECT outbox_id FROM delivery_attempts WHERE provider_message_id=?",
      )
      .get(input.providerMessageId);
    if (assigned && assigned.outbox_id !== outboxId)
      fail(
        409,
        "Diese Anbieter-Nachricht gehört bereits zu einem anderen Auftrag.",
      );
    await db
      .prepare(
        `UPDATE delivery_attempts SET provider_message_id=?,lease_token=NULL,
    lease_until=NULL,updated_at=? WHERE outbox_id=?`,
      )
      .run(input.providerMessageId, at, outboxId);
    await db
      .prepare(
        "UPDATE outbox SET state='provider_accepted',detail=? WHERE id=?",
      )
      .run(
        "Anbieter-Nachricht durch Operator zugeordnet. Kein erneuter Versand.",
        outboxId,
      );
    await applyReceipt(
      db,
      { ...item, state: "provider_accepted" },
      receipt,
      at,
    );
    return {
      state: (
        await db.prepare("SELECT state FROM outbox WHERE id=?").get(outboxId)
      ).state,
    };
  });
}

export async function retryDelivery(db, tenantId, outboxId, at = Date.now()) {
  return transaction(db, async () => {
    const item = await db
      .prepare(
        `SELECT o.*,a.provider_message_id FROM outbox o
    LEFT JOIN delivery_attempts a ON a.outbox_id=o.id WHERE o.id=? AND o.tenant_id=?`,
      )
      .get(outboxId, tenantId);
    if (!item) fail(404, "Zustellauftrag nicht gefunden.");
    if (
      !["summary", "whatsapp_reply"].includes(item.kind) ||
      !["blocked", "failed"].includes(item.state) ||
      item.provider_message_id
    )
      fail(
        409,
        "Dieser Auftrag darf nicht erneut versendet werden. Unklare oder bereits angenommene Sendungen zuerst beim Anbieter prüfen.",
      );
    await db
      .prepare("UPDATE outbox SET state='ready',detail=? WHERE id=?")
      .run(
        "Operator hat einen erneuten Versuch freigegeben. Zustimmung und Versandfenster werden erneut geprüft.",
        outboxId,
      );
    await db
      .prepare(
        `UPDATE delivery_attempts SET attempts=0,next_attempt_at=0,
    lease_token=NULL,lease_until=NULL,last_error_code=NULL,updated_at=? WHERE outbox_id=?`,
      )
      .run(at, outboxId);
    return { state: "ready" };
  });
}
