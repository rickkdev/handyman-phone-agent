import { createHash, randomUUID } from "node:crypto";
import { transaction } from "./db.mjs";

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new AppError(status, message);
};
export const now = () => new Date().toISOString();
export const hash = (value) => createHash("sha256").update(value).digest("hex");

export function text(value, name, max = 5000, optional = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!optional && !value.trim())
  )
    fail(400, `${name} fehlt oder ist ungültig.`);
  return value.trim();
}
export function phone(value, optional = false) {
  if (optional && (value === "" || value === undefined)) return "";
  const result = text(value, "Telefonnummer", 20).replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(result))
    fail(
      400,
      "Telefonnummer bitte international angeben, zum Beispiel +493012345678.",
    );
  return result;
}
export function object(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail(400, "Ein JSON-Objekt wird benötigt.");
  return value;
}

export const profileLabels = {
  name: "Betriebsname",
  services: "Leistungen",
  serviceArea: "Einzugsgebiet",
  openingHours: "Öffnungszeiten",
  phone: "Geschäftsnummer",
  email: "E-Mail",
  faqs: "Häufige Fragen",
  appointmentRules: "Rückrufregeln",
  escalationRules: "Eskalationsregeln",
  unknownAnswer: "Umgang mit unbekannten Antworten",
  timezone: "Zeitzone",
};
const aliases = {
  name: "name",
  betriebsname: "name",
  firma: "name",
  unternehmen: "name",
  leistungen: "services",
  services: "services",
  einzugsgebiet: "serviceArea",
  einsatzgebiet: "serviceArea",
  gebiet: "serviceArea",
  servicearea: "serviceArea",
  öffnungszeiten: "openingHours",
  openinghours: "openingHours",
  telefon: "phone",
  geschäftsnummer: "phone",
  phone: "phone",
  email: "email",
  "e-mail": "email",
  "e-mail-adresse": "email",
  faq: "faqs",
  faqs: "faqs",
  "häufige fragen": "faqs",
  "häufige fragen und antworten": "faqs",
  rückrufregeln: "appointmentRules",
  terminregeln: "appointmentRules",
  appointmentrules: "appointmentRules",
  "regeln für termine und rückrufe": "appointmentRules",
  eskalation: "escalationRules",
  eskalationsregeln: "escalationRules",
  escalationrules: "escalationRules",
  "dringende anliegen und eskalation": "escalationRules",
  unbekannt: "unknownAnswer",
  unknownanswer: "unknownAnswer",
  "umgang mit unbekannten antworten": "unknownAnswer",
  zeitzone: "timezone",
  timezone: "timezone",
};

export function emptyProfile(business) {
  return {
    name: business.name,
    services: "",
    serviceArea: "",
    openingHours: "",
    phone: "",
    email: "",
    faqs: "",
    appointmentRules: "",
    escalationRules: "",
    unknownAnswer:
      "Ich habe dazu keine verlässliche Information. Ich nehme Ihr Anliegen für einen Rückruf auf.",
    timezone: "Europe/Berlin",
    calendarHours: { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" },
  };
}
export function parseProfilePatch(input) {
  object(input);
  const patch = {};
  for (const [field, value] of Object.entries(input)) {
    if (field === "calendarHours") {
      object(value);
      if (
        Object.keys(value).some(
          (key) => !["days", "start", "end"].includes(key),
        ) ||
        typeof value.start !== "string" ||
        typeof value.end !== "string"
      )
        fail(
          400,
          "Kalenderarbeitszeiten benötigen Wochentage sowie Uhrzeiten als Text.",
        );
      if (
        !Array.isArray(value.days) ||
        !value.days.length ||
        value.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
      )
        fail(400, "Kalendertage müssen zwischen 0 und 6 liegen.");
      if (
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.start) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.end) ||
        value.end <= value.start
      )
        fail(
          400,
          "Die Kalenderarbeitszeit muss am selben Tag beginnen und enden.",
        );
      patch.calendarHours = {
        days: [...new Set(value.days)],
        start: value.start,
        end: value.end,
      };
    } else {
      if (!Object.hasOwn(profileLabels, field))
        fail(400, "Unbekanntes Profilfeld.");
      patch[field] = text(value, profileLabels[field], 12000, true);
      if (field === "phone" && patch[field]) patch[field] = phone(patch[field]);
      if (
        field === "email" &&
        patch[field] &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch[field])
      )
        fail(400, "Die E-Mail-Adresse ist ungültig.");
      if (field === "timezone") {
        try {
          new Intl.DateTimeFormat("de-DE", { timeZone: patch[field] }).format();
        } catch {
          fail(400, "Bitte eine gültige IANA-Zeitzone wählen.");
        }
      }
    }
  }
  if (!Object.keys(patch).length) fail(400, "Keine Profiländerung angegeben.");
  return patch;
}

export function profileGaps(profile) {
  return Object.entries(profileLabels)
    .filter(([field]) => !profile[field]?.trim())
    .map(([, label]) => `Bitte ${label} ergänzen.`);
}

export async function getProfile(db, tenantId) {
  const row = await db
    .prepare("SELECT * FROM profiles WHERE tenant_id=?")
    .get(tenantId);
  if (!row) fail(404, "Betriebsprofil nicht gefunden.");
  const draft = JSON.parse(row.draft);
  return {
    draft,
    approved: row.approved ? JSON.parse(row.approved) : null,
    version: row.version,
    approvedVersion: row.approved_version,
    gaps: profileGaps(draft),
  };
}
export async function updateProfile(db, tenantId, version, input, source) {
  if (!Number.isInteger(version)) fail(400, "Profilversion fehlt.");
  const patch = parseProfilePatch(input);
  const current = await getProfile(db, tenantId);
  if (current.version !== version)
    fail(
      409,
      "Das Profil wurde inzwischen geändert. Bitte neu laden und erneut prüfen.",
    );
  const draft = { ...current.draft, ...patch };
  const changed = await db
    .prepare(
      "UPDATE profiles SET draft=?,version=version+1,updated_at=? WHERE tenant_id=? AND version=?",
    )
    .run(JSON.stringify(draft), now(), tenantId, version);
  if (!changed.changes) fail(409, "Das Profil wurde inzwischen geändert.");
  await db
    .prepare("INSERT INTO profile_history VALUES(?,?,?,?,?,?)")
    .run(
      randomUUID(),
      tenantId,
      version + 1,
      JSON.stringify(draft),
      source,
      now(),
    );
  return await getProfile(db, tenantId);
}
export async function approveProfile(db, tenantId, version) {
  const current = await getProfile(db, tenantId);
  if (current.version !== version)
    fail(
      409,
      "Die angezeigte Profilversion ist veraltet. Bitte erneut prüfen.",
    );
  if (current.gaps.length) fail(422, current.gaps.join(" "));
  await db
    .prepare(
      "UPDATE profiles SET approved=draft,approved_version=version,updated_at=? WHERE tenant_id=? AND version=?",
    )
    .run(now(), tenantId, version);
  return await getProfile(db, tenantId);
}
export async function extractProfile(db, tenantId, content, source = "web") {
  const input = text(content, "Beschreibung", 24000);
  const patch = {};
  const ignored = [];
  for (const line of input.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:=]{2,45})\s*[:=]\s*(.+)$/);
    if (!match) {
      if (line.trim()) ignored.push(line.trim());
      continue;
    }
    const field = aliases[match[1].trim().toLowerCase()];
    if (field) {
      if (patch[field] && patch[field] !== match[2].trim())
        fail(
          422,
          `Widersprüchliche Angaben für ${profileLabels[field]}. Bitte eine Angabe auswählen.`,
        );
      patch[field] = match[2].trim();
    } else ignored.push(line.trim());
  }
  if (!Object.keys(patch).length)
    return {
      ...(await getProfile(db, tenantId)),
      mode: "rule_based",
      followUp:
        "Bitte geben Sie Ihre Angaben mit Feldnamen an, zum Beispiel „Leistungen: Reparaturen“. Freie Erzählungen können lokal noch nicht zuverlässig ausgewertet werden.",
      unparsed: ignored,
    };
  const result = await updateProfile(
    db,
    tenantId,
    (await getProfile(db, tenantId)).version,
    patch,
    source,
  );
  return {
    ...result,
    mode: "rule_based",
    followUp: ignored.length
      ? "Einige Angaben wurden nicht erkannt. Bitte im Formular zuordnen und ergänzen."
      : "Bitte prüfen Sie die erkannten Angaben vor der Freigabe.",
    unparsed: ignored,
  };
}

function localParts(timestamp, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
}
export function zonedInstant(date, clock, timezone) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = clock.split(":").map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = desired;
  for (let index = 0; index < 3; index++) {
    const p = localParts(timestamp, timezone);
    const actual = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute),
    );
    timestamp += desired - actual;
  }
  const p = localParts(timestamp, timezone);
  if (
    `${p.year}-${p.month}-${p.day}` !== date ||
    `${p.hour}:${p.minute}` !== clock
  )
    return null;
  return timestamp;
}
async function approvedProfile(db, tenantId) {
  const profile = (await getProfile(db, tenantId)).approved;
  if (!profile)
    fail(409, "Bitte zuerst das Betriebsprofil prüfen und freigeben.");
  return profile;
}
function dateInput(input) {
  const date = text(input, "Datum", 10);
  const timestamp = Date.parse(`${date}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== date
  )
    fail(400, "Bitte ein gültiges Datum wählen.");
  return date;
}
function interval(start, end) {
  if (
    typeof start !== "string" ||
    typeof end !== "string" ||
    !/(Z|[+-]\d\d:\d\d)$/.test(start) ||
    !/(Z|[+-]\d\d:\d\d)$/.test(end)
  )
    fail(400, "Zeitangaben benötigen eine Zeitzone.");
  const a = Date.parse(start),
    b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a)
    fail(400, "Das Zeitfenster ist ungültig.");
  return { start: new Date(a).toISOString(), end: new Date(b).toISOString() };
}
async function overlaps(db, tenantId, start, end) {
  return Boolean(
    (await db
      .prepare(
        "SELECT id FROM callbacks WHERE tenant_id=? AND status!='cancelled' AND start<? AND end>? LIMIT 1",
      )
      .get(tenantId, end, start)) ||
    (await db
      .prepare(
        "SELECT id FROM blocks WHERE tenant_id=? AND start<? AND end>? LIMIT 1",
      )
      .get(tenantId, end, start)),
  );
}
function withinHours(profile, start, end) {
  const a = localParts(start, profile.timezone),
    b = localParts(end, profile.timezone);
  const date = `${a.year}-${a.month}-${a.day}`;
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const opens = zonedInstant(
      date,
      profile.calendarHours.start,
      profile.timezone,
    ),
    closes = zonedInstant(date, profile.calendarHours.end, profile.timezone);
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    profile.calendarHours.days.includes(weekday) &&
    opens !== null &&
    closes !== null &&
    Date.parse(start) >= opens &&
    Date.parse(end) <= closes
  );
}
export async function availability(db, tenantId, input) {
  const date = dateInput(input),
    profile = await approvedProfile(db, tenantId),
    slots = [];
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (profile.calendarHours.days.includes(weekday)) {
    const a = zonedInstant(date, profile.calendarHours.start, profile.timezone),
      b = zonedInstant(date, profile.calendarHours.end, profile.timezone);
    if (a !== null && b !== null)
      for (let time = a; time + 30 * 60000 <= b; time += 30 * 60000) {
        const start = new Date(time).toISOString(),
          end = new Date(time + 30 * 60000).toISOString();
        if (time > Date.now() && !(await overlaps(db, tenantId, start, end)))
          slots.push({ start, end });
      }
  }
  return {
    slots,
    timezone: profile.timezone,
    source: "internal",
    status: "available",
    notice:
      "Freie Fenster im internen Kalender sind noch keine Terminbestätigung.",
  };
}
export async function createCallback(db, tenantId, input, source = "web") {
  object(input);
  const profile = await approvedProfile(db, tenantId);
  const { start, end } = interval(input.start, input.end);
  const duration = Date.parse(end) - Date.parse(start);
  if (Date.parse(start) <= Date.now())
    fail(422, "Das Rückruffenster muss in der Zukunft liegen.");
  if (duration < 5 * 60000 || duration > 120 * 60000)
    fail(
      422,
      "Ein Rückruffenster muss zwischen 5 und 120 Minuten dauern. Es ist keine Arbeitsdauer.",
    );
  if (!withinHours(profile, start, end))
    fail(
      422,
      "Das Rückruffenster liegt außerhalb der freigegebenen Kalenderarbeitszeit.",
    );
  if (await overlaps(db, tenantId, start, end))
    fail(
      409,
      "Dieses Zeitfenster ist inzwischen belegt oder gesperrt. Bitte ein anderes wählen.",
    );
  const callback = {
    id: randomUUID(),
    callerName: text(input.callerName, "Name", 160),
    callerPhone: phone(input.callerPhone),
    reason: text(input.reason, "Anliegen", 2000),
    start,
    end,
    status: "requested",
    source,
    createdAt: now(),
  };
  await db
    .prepare("INSERT INTO callbacks VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(
      callback.id,
      tenantId,
      callback.callerName,
      callback.callerPhone,
      callback.reason,
      start,
      end,
      callback.status,
      source,
      callback.createdAt,
    );
  return callback;
}
export async function changeCallback(db, tenantId, id, status) {
  if (!["confirmed", "cancelled"].includes(status))
    fail(400, "Ungültiger Rückrufstatus.");
  const callback = await db
    .prepare("SELECT * FROM callbacks WHERE id=? AND tenant_id=?")
    .get(id, tenantId);
  if (!callback) fail(404, "Rückrufanfrage nicht gefunden.");
  if (callback.status === "cancelled" && status !== "cancelled")
    fail(
      409,
      "Eine stornierte Anfrage kann nicht bestätigt werden. Bitte eine neue Anfrage anlegen.",
    );
  if (status === "confirmed" && Date.parse(callback.end) <= Date.now())
    fail(422, "Ein vergangener Rückruf kann nicht bestätigt werden.");
  await db
    .prepare("UPDATE callbacks SET status=? WHERE id=? AND tenant_id=?")
    .run(status, id, tenantId);
  return {
    id,
    status,
    notice:
      status === "confirmed"
        ? "Rückruf bestätigt. Kein Arbeits- oder Servicetermin zugesagt."
        : "Rückruf storniert.",
  };
}
export async function createBlock(db, tenantId, input) {
  const { start, end } = interval(input.start, input.end);
  if (Date.parse(end) <= Date.now())
    fail(422, "Eine Sperrzeit muss in der Zukunft liegen.");
  if (await overlaps(db, tenantId, start, end))
    fail(
      409,
      "Die Sperrzeit überschneidet eine bestehende Anfrage oder Sperrzeit. Bitte zuerst die Anfrage bearbeiten.",
    );
  const block = {
    id: randomUUID(),
    start,
    end,
    reason: text(input.reason || "Nicht verfügbar", "Grund", 500),
  };
  await db
    .prepare("INSERT INTO blocks VALUES(?,?,?,?,?)")
    .run(block.id, tenantId, start, end, block.reason);
  return block;
}
export async function idempotent(db, tenantId, scope, key, input, fn) {
  text(key, "Wiederholungsschlüssel", 200);
  return await transaction(db, async () => {
    const digest = hash(JSON.stringify(input));
    const old = await db
      .prepare(
        "SELECT * FROM idempotency WHERE tenant_id=? AND scope=? AND key=?",
      )
      .get(tenantId, scope, key);
    if (old) {
      if (old.request_hash !== digest)
        fail(
          409,
          "Dieser Wiederholungsschlüssel wurde für andere Daten verwendet.",
        );
      return JSON.parse(old.response);
    }
    const result = await fn();
    await db
      .prepare("INSERT INTO idempotency VALUES(?,?,?,?,?)")
      .run(tenantId, scope, key, digest, JSON.stringify(result));
    await db
      .prepare("INSERT INTO idempotency_age VALUES(?,?,?,?)")
      .run(tenantId, scope, key, now());
    return result;
  });
}

export async function addMessage(db, tenantId, direction, content, source) {
  const message = {
    id: randomUUID(),
    direction,
    text: content,
    source,
    createdAt: now(),
  };
  await db
    .prepare("INSERT INTO messages VALUES(?,?,?,?,?,?)")
    .run(message.id, tenantId, direction, content, source, message.createdAt);
  return message;
}
export async function queueDelivery(db, tenantId, kind, payload) {
  await db
    .prepare("INSERT INTO outbox VALUES(?,?,?,?,?,?,?)")
    .run(
      randomUUID(),
      tenantId,
      kind,
      JSON.stringify(payload),
      "blocked",
      "Kein Versand autorisiert. Produktionskanal noch nicht verbunden.",
      now(),
    );
}
export async function callbacksFor(db, tenantId) {
  return await db
    .prepare(
      "SELECT id,caller_name AS callerName,caller_phone AS callerPhone,reason,start,end,status,source,created_at AS createdAt FROM callbacks WHERE tenant_id=? ORDER BY start",
    )
    .all(tenantId);
}
export async function callsFor(db, tenantId) {
  return (
    await db
      .prepare(
        "SELECT id,caller_name AS callerName,caller_phone AS callerPhone,question,summary,data,source,status,created_at AS createdAt FROM calls WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100",
      )
      .all(tenantId)
  ).map((row) => ({ ...row, data: JSON.parse(row.data) }));
}

function localDateTime(instant, timezone) {
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(instant));
}
function localWindow(start, end, timezone) {
  const endTime = new Intl.DateTimeFormat("de-DE", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(end));
  return `${localDateTime(start, timezone)} bis ${endTime} Uhr (${timezone})`;
}

export async function ownerCommand(
  db,
  tenantId,
  rawText,
  source = "simulation",
) {
  const input = text(rawText, "Nachricht", 24000),
    lower = input.toLowerCase();
  await addMessage(db, tenantId, "owner", input, source);
  let reply;
  if (/^sprachnachrichten (erlauben|widerrufen)$/i.test(input)) {
    const allowed = lower.endsWith("erlauben");
    await db
      .prepare(
        "INSERT INTO voice_consents VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET allowed=excluded.allowed,updated_at=excluded.updated_at",
      )
      .run(tenantId, allowed ? 1 : 0, now());
    reply = allowed
      ? "Sie haben zugestimmt, künftige WhatsApp-Sprachnachrichten an ElevenLabs zur deutschen Transkription zu übertragen. Audio wird hier nicht gespeichert. Erkannte Informationen bleiben Entwurf. Mit „Sprachnachrichten widerrufen“ können Sie die Zustimmung widerrufen."
      : "Die Zustimmung zur automatischen Transkription ist widerrufen. Neue Sprachnachrichten werden nicht übertragen.";
  } else if (/^profil\s*:/i.test(input)) {
    const content = input.replace(/^profil\s*:/i, "").trim();
    const result = await extractProfile(db, tenantId, content, "whatsapp");
    const review = Object.entries(profileLabels)
      .map(([field, label]) => `${label}: ${result.draft[field] || "fehlt"}`)
      .join("\n");
    reply = `Entwurf gespeichert. Bitte prüfen:\n${review}\nKalender: ${result.draft.calendarHours.start} bis ${result.draft.calendarHours.end}, Zeitzone ${result.draft.timezone}.\n${result.gaps.join("\n")}\n${result.followUp}\nZur Aktivierung ausdrücklich „Freigeben ${result.version}“ senden.`;
  } else if (/^freigeben(?:\s+\d+)?$/i.test(input)) {
    const version = Number(input.match(/\d+$/)?.[0]);
    if (!Number.isInteger(version) || version < 1)
      reply = `Bitte die geprüfte Profilversion nennen: „Freigeben ${(await getProfile(db, tenantId)).version}“.`;
    else {
      await approveProfile(db, tenantId, version);
      reply = `Profilversion ${version} freigegeben. Der Telefonempfang nutzt jetzt diese Angaben.`;
    }
  } else if (/^(rückrufe|rueckrufe)$/i.test(input)) {
    const rows = (await callbacksFor(db, tenantId)).filter(
      (row) => row.status !== "cancelled",
    );
    const currentProfile = await getProfile(db, tenantId);
    const timezone = (currentProfile.approved || currentProfile.draft).timezone;
    reply = rows.length
      ? rows
          .map(
            (row) =>
              `${row.id}: ${row.callerName}, ${localWindow(row.start, row.end, timezone)}, ${row.status === "confirmed" ? "Rückruf bestätigt" : "vorläufig angefragt"}. ${row.reason}`,
          )
          .join("\n")
      : "Es liegen keine offenen Rückrufanfragen vor.";
  } else if (
    /^(verfügbarkeit|verfuegbarkeit)(?:\s+\d{4}-\d{2}-\d{2})?$/i.test(input)
  ) {
    const p = localParts(
      Date.now(),
      (await approvedProfile(db, tenantId)).timezone,
    );
    const date =
      input.match(/\d{4}-\d{2}-\d{2}/)?.[0] || `${p.year}-${p.month}-${p.day}`;
    const result = await availability(db, tenantId, date);
    reply = `Interner Kalender, ${result.timezone}. ${
      result.slots.length
        ? result.slots
            .slice(0, 8)
            .map((slot) => localWindow(slot.start, slot.end, result.timezone))
            .join("; ")
        : "Keine freien Rückruffenster."
    } Kein externer Kalender verbunden. Eine freie Zeit ist noch keine Bestätigung.`;
  } else if (/^(bestätigen|stornieren)\s+[\da-f-]{36}$/i.test(input)) {
    const [verb, id] = input.split(/\s+/);
    const status =
      verb.toLowerCase() === "bestätigen" ? "confirmed" : "cancelled";
    if (
      !(await db
        .prepare("SELECT id FROM callbacks WHERE id=? AND tenant_id=?")
        .get(id, tenantId))
    )
      fail(404, "Rückrufanfrage nicht gefunden.");
    const code = randomUUID().slice(0, 8);
    await db
      .prepare(
        "INSERT INTO pending_commands VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET command=excluded.command,expires_at=excluded.expires_at",
      )
      .run(
        tenantId,
        JSON.stringify({ kind: "callback", id, status, code }),
        Date.now() + 10 * 60000,
      );
    reply = `Bitte bestätigen Sie die Änderung zu ${id} mit „Ja ${code}“. Es geht ausschließlich um einen Rückruf.`;
  } else if (/^sperren\s+\S+\s+\S+/i.test(input)) {
    const [, start, end, ...reason] = input.split(/\s+/);
    const times = interval(start, end);
    const code = randomUUID().slice(0, 8);
    await db
      .prepare(
        "INSERT INTO pending_commands VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET command=excluded.command,expires_at=excluded.expires_at",
      )
      .run(
        tenantId,
        JSON.stringify({
          kind: "block",
          ...times,
          reason: reason.join(" ") || "Nicht verfügbar",
          code,
        }),
        Date.now() + 10 * 60000,
      );
    reply = `Sperrzeit: ${localWindow(times.start, times.end, (await approvedProfile(db, tenantId)).timezone)}. Mit „Ja ${code}“ bestätigen.`;
  } else if (/^ja\s+[\da-f-]{8}$/i.test(input)) {
    const pending = await db
      .prepare("SELECT * FROM pending_commands WHERE tenant_id=?")
      .get(tenantId);
    if (!pending || pending.expires_at < Date.now())
      fail(422, "Keine gültige Änderung zur Bestätigung vorhanden.");
    const command = JSON.parse(pending.command);
    if (input.slice(3).toLowerCase() !== command.code)
      fail(422, "Der Bestätigungscode passt nicht zur Änderung.");
    if (command.kind === "callback")
      reply = (await changeCallback(db, tenantId, command.id, command.status))
        .notice;
    else {
      const block = await createBlock(db, tenantId, command);
      reply = `Sperrzeit gespeichert: ${localWindow(block.start, block.end, (await approvedProfile(db, tenantId)).timezone)}.`;
    }
    await db
      .prepare("DELETE FROM pending_commands WHERE tenant_id=?")
      .run(tenantId);
  } else if (lower === "profil") {
    const profile = await getProfile(db, tenantId);
    reply = `Profilentwurf ${profile.version}:\n${Object.entries(profileLabels)
      .map(([field, label]) => `${label}: ${profile.draft[field] || "fehlt"}`)
      .join(
        "\n",
      )}\n${profile.gaps.join("\n")}\nÄnderung: „Profil: Leistungen = Reparaturen“. Freigabe: „Freigeben ${profile.version}“.`;
  } else {
    reply =
      "Ich verwalte Ihren Betrieb. Senden Sie „Profil: Leistungen = Reparaturen“, „Profil“, „Rückrufe“, „Verfügbarkeit YYYY-MM-DD“ oder „Sperren START_ISO ENDE_ISO Grund“. Profiländerungen werden erst nach „Freigeben VERSION“ aktiv. Für Sprachnachrichten: Mit „Sprachnachrichten erlauben“ stimmen Sie der Übertragung an ElevenLabs zur Transkription zu. „Sprachnachrichten widerrufen“ beendet diese Zustimmung. Dies ist ein regelbasierter Assistent.";
  }
  await addMessage(db, tenantId, "assistant", reply, source);
  return { reply };
}

const faqStopwords = new Set([
  "aber",
  "alle",
  "auch",
  "beim",
  "bitte",
  "dann",
  "darf",
  "dass",
  "dem",
  "den",
  "der",
  "des",
  "die",
  "dies",
  "diese",
  "dieser",
  "dieses",
  "einen",
  "einem",
  "einer",
  "eine",
  "eines",
  "etwas",
  "gibt",
  "haben",
  "habe",
  "hätte",
  "hier",
  "ihre",
  "ihren",
  "ihrem",
  "ihnen",
  "ihres",
  "kann",
  "können",
  "könnte",
  "möchte",
  "nach",
  "noch",
  "oder",
  "sind",
  "soll",
  "über",
  "unter",
  "wann",
  "was",
  "welche",
  "welchen",
  "welcher",
  "welches",
  "wenn",
  "werden",
  "wird",
  "wurde",
]);
function faqKeywords(value) {
  return (value.toLowerCase().match(/[a-zäöüß]{4,}/g) || []).filter(
    (word) => !faqStopwords.has(word),
  );
}
function faqAnswer(question, faqs) {
  const words = new Set(faqKeywords(question));
  const matches = faqs.split(/\n/).filter((line) => {
    const separator = line.search(/[:?]/);
    if (separator < 0) return false;
    const keywords = faqKeywords(line.slice(0, separator));
    return keywords.length > 0 && keywords.every((word) => words.has(word));
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export async function reception(db, tenantId, input) {
  const profile = await approvedProfile(db, tenantId);
  const question = text(input.question, "Anliegen", 4000);
  const lower = question.toLowerCase();
  let fact;
  if (
    /notfall|gefahr|gasgeruch|riecht.{0,30}gas|gas.{0,30}(riecht|austritt|tritt.*aus)|wasser.*läuft/.test(
      lower,
    )
  )
    fact = profile.escalationRules;
  else if (/öffn|geöffnet|wann.*offen/.test(lower)) fact = profile.openingHours;
  else if (/leist|repar|angebot|bieten/.test(lower)) fact = profile.services;
  else if (/gebiet|anfahrt|arbeiten sie in|welch.{0,12}ort/.test(lower))
    fact = profile.serviceArea;
  else if (/mail|kontakt|telefon/.test(lower))
    fact = `${profile.phone}, ${profile.email}`;
  else fact = faqAnswer(question, profile.faqs);
  let answer = `Guten Tag, hier ist die KI von ${profile.name}. ${fact || profile.unknownAnswer}`;
  let callback;
  const callbackDeclined =
    /(?:kein(?:en)?|ohne)\s+(?:rückruf|rueckruf)|nicht.{0,25}(?:zurück|zurueck)|(?:rückruf|rueckruf).{0,15}nicht/.test(
      lower,
    );
  const callbackIntent =
    !callbackDeclined &&
    (Boolean(input.start || input.end) ||
      /rückruf|rueckruf|zurückrufen|zurueckrufen|rufen.{0,30}zurück/.test(
        lower,
      ));
  if (callbackIntent && (input.start || input.end)) {
    callback = await createCallback(
      db,
      tenantId,
      { ...input, reason: question },
      "simulation",
    );
    answer +=
      " Ich habe Ihren Rückrufwunsch vorläufig aufgenommen. Der Betrieb muss den Rückruf noch bestätigen. Ein Arbeits- oder Servicetermin ist damit nicht vereinbart.";
  } else if (callbackIntent)
    answer +=
      " Ich habe Ihren Rückrufwunsch ohne Zeitfenster aufgenommen. Das gewünschte Rückruffenster muss noch geklärt werden. Es ist noch keine Zeit reserviert. Einen Arbeitstermin oder eine Arbeitsdauer kann ich nicht zusagen.";
  else if (/termin|dauer|job/.test(lower))
    answer +=
      " Ich kann einen Rückrufwunsch aufnehmen. Einen Arbeitstermin oder eine Arbeitsdauer kann ich nicht zusagen.";
  const openPoints = fact ? [] : [question];
  if (callbackIntent && !callback)
    openPoints.push(
      "Gewünschtes Rückruffenster mit dem Anrufer klären. Noch keine Zeit reserviert.",
    );
  const call = {
    id: randomUUID(),
    callerName: text(input.callerName, "Name", 160),
    callerPhone: phone(input.callerPhone),
    question,
    summary: `Simulierter Anruf. ${input.callerName} fragt: ${question} ${fact ? "Auskunft aus dem freigegebenen Betriebsprofil erteilt." : "Offene Frage für den Betrieb erfasst."}${callback ? " Rückruf vorläufig angefragt. Kein Arbeitstermin zugesagt." : callbackIntent ? " Rückrufwunsch erfasst. Zeitfenster noch zu klären, keine Zeit reserviert und kein Arbeitstermin zugesagt." : ""}`,
    data: {
      anliegen: question,
      kategorie: callbackIntent ? "rueckruf" : "auskunft",
      beantwortet: Boolean(fact),
      rueckruf_gewuenscht: callbackIntent,
      rueckruf_zeitwunsch: callbackIntent ? question : null,
      offene_punkte: openPoints,
    },
    source: "simulation",
    status: "completed",
    createdAt: now(),
  };
  await db
    .prepare("INSERT INTO calls VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run(
      call.id,
      tenantId,
      null,
      call.callerName,
      call.callerPhone,
      question,
      call.summary,
      JSON.stringify(call.data),
      "simulation",
      "completed",
      call.createdAt,
    );
  await queueDelivery(db, tenantId, "summary", {
    callId: call.id,
    summary: call.summary,
  });
  return {
    answer,
    call,
    ...(callback ? { callback } : {}),
    mode: "rule_based_simulation",
  };
}
