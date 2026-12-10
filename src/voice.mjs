import { randomUUID } from "node:crypto";
import { handleVapi } from "./webhooks.mjs";
import { transaction } from "./db.mjs";
import { buildCallAssistant } from "./assistant.mjs";
import { fail, getProfile, now, text } from "./domain.mjs";

export async function startBrowserCall(
  db,
  config,
  tenantId,
  { fetchImpl = fetch } = {},
) {
  if (!config.credentials.VAPI_API_KEY)
    fail(
      503,
      "Der Browser-Anruf ist noch nicht eingerichtet. Der Vapi-Zugang fehlt.",
    );
  if (!config.publicOrigin?.startsWith("https://"))
    fail(
      503,
      "Der Browser-Anruf benötigt einen erreichbaren HTTPS-Webhook für das Betriebswissen.",
    );
  const { approved, approvedVersion } = await getProfile(db, tenantId);
  if (!approved)
    fail(409, "Bitte zuerst Betriebswissen speichern und freigeben.");
  const id = randomUUID();
  const maxDurationSeconds = config.maxCallDurationSeconds || 600;
  await transaction(db, async () => {
    const status = (
      await db
        .prepare("SELECT status FROM business_access WHERE tenant_id=?")
        .get(tenantId)
    )?.status;
    if (!["setup", "active"].includes(status))
      fail(403, "Der Empfang dieses Betriebs wurde angehalten.");
    const before = new Date(
      Date.now() - (maxDurationSeconds + 300) * 1000,
    ).toISOString();
    await db
      .prepare(
        "UPDATE calls SET status='report_missing' WHERE source IN ('vapi','browser_demo') AND status IN ('connecting','in_progress') AND created_at<?",
      )
      .run(before);
    const total = (
      await db
        .prepare(
          "SELECT COUNT(*) AS count FROM calls WHERE source IN ('vapi','browser_demo') AND status IN ('connecting','in_progress')",
        )
        .get()
    ).count;
    const own = (
      await db
        .prepare(
          "SELECT COUNT(*) AS count FROM calls WHERE tenant_id=? AND source IN ('vapi','browser_demo') AND status IN ('connecting','in_progress')",
        )
        .get(tenantId)
    ).count;
    if (
      total >= (config.maxConcurrentCalls || 4) ||
      own >= (config.maxConcurrentCallsPerBusiness || 2)
    )
      fail(503, "Der Empfang ist ausgelastet. Bitte später erneut versuchen.");
    await db
      .prepare("INSERT INTO calls VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(
        id,
        tenantId,
        null,
        "",
        "",
        "",
        "",
        "{}",
        "browser_demo",
        "connecting",
        now(),
      );
    await db
      .prepare(
        "INSERT INTO call_metrics(call_id,approved_version,profile_snapshot) VALUES(?,?,?)",
      )
      .run(id, approvedVersion || null, JSON.stringify(approved));
  });
  let stage = "provider_request";
  let httpStatus = null;
  try {
    const response = await fetchImpl("https://api.vapi.ai/call", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.credentials.VAPI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        assistant: buildCallAssistant(approved, config),
        transport: {
          provider: "vapi.websocket",
          audioFormat: {
            format: "pcm_s16le",
            container: "raw",
            sampleRate: 16000,
          },
        },
      }),
      signal: AbortSignal.timeout(20000),
      redirect: "error",
    });
    stage = "provider_response";
    httpStatus = response.status;
    if (!response.ok) {
      if (response.status === 400) {
        const error = await response.json().catch(() => null);
        if (
          typeof error?.message === "string" &&
          /^Your Wallet Balance is -?\d+(?:\.\d+)?\. Please Purchase More Credits or Upgrade Your Plan Before Proceeding\.$/.test(
            error.message,
          )
        )
          stage = "provider_balance";
      }
      throw new Error("Provider unavailable");
    }
    const call = await response.json();
    stage = "transport_validation";
    const providerId =
      typeof call.id === "string" && /^[a-f0-9-]{36}$/i.test(call.id)
        ? call.id
        : null;
    const url = new URL(call.transport?.websocketCallUrl);
    if (
      !providerId ||
      call.type !== "vapi.websocketCall" ||
      url.protocol !== "wss:" ||
      (url.hostname !== "api.vapi.ai" &&
        !/^phone-call-websocket\.[a-z0-9-]+\.vapi\.ai$/.test(url.hostname)) ||
      url.port ||
      url.username ||
      url.password
    )
      throw new Error("Invalid browser transport");
    stage = "session_persistence";
    await db
      .prepare(
        "UPDATE calls SET provider_id=?,status='in_progress' WHERE id=? AND tenant_id=? AND status='connecting'",
      )
      .run(providerId, id, tenantId);
    return {
      id,
      websocketUrl: url.href,
      sampleRate: 16000,
      maxDurationSeconds,
    };
  } catch {
    await db
      .prepare(
        "UPDATE calls SET status='failed' WHERE id=? AND tenant_id=? AND status='connecting'",
      )
      .run(id, tenantId);
    await db
      .prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)")
      .run(
        randomUUID(),
        "browser_voice",
        "failed",
        JSON.stringify({ stage, httpStatus }),
        now(),
      );
    if (stage === "provider_balance")
      fail(
        503,
        "Der Demo-Anruf ist derzeit nicht verfügbar, weil das Guthaben des Sprachdienstes aufgebraucht ist. Bitte kontaktieren Sie Ihren Betreiber.",
      );
    fail(
      502,
      "Der Browser-Anruf konnte nicht verbunden werden. Bitte erneut versuchen.",
    );
  }
}

export async function endBrowserCall(db, tenantId, input) {
  const id = text(input.id, "Demo-Anruf-ID", 150);
  const call = await db
    .prepare(
      "SELECT id FROM calls WHERE id=? AND tenant_id=? AND source='browser_demo'",
    )
    .get(id, tenantId);
  if (!call) fail(404, "Dieser Demo-Anruf wurde nicht gefunden.");
  await db
    .prepare(
      "UPDATE calls SET status='ended' WHERE id=? AND status IN ('connecting','in_progress')",
    )
    .run(id);
  return { ok: true };
}

export async function reconcileCalls(
  db,
  config,
  { fetchImpl = fetch, batchSize = 20 } = {},
) {
  if (!config.credentials.VAPI_API_KEY) return { checked: 0, disabled: true };
  const before = new Date(
    Date.now() - ((config.maxCallDurationSeconds || 600) + 300) * 1000,
  ).toISOString();
  const rows = await db
    .prepare(
      "SELECT provider_id FROM calls WHERE (source='browser_demo' OR (source='vapi' AND ?=1)) AND provider_id IS NOT NULL AND (status='report_missing' OR (status IN ('connecting','in_progress') AND created_at<?)) LIMIT ?",
    )
    .all(
      config.voiceEnabled ? 1 : 0,
      before,
      Math.max(1, Math.min(20, batchSize)),
    );
  let recovered = 0;
  for (const row of rows) {
    try {
      const response = await fetchImpl(
        `https://api.vapi.ai/call/${encodeURIComponent(row.provider_id)}`,
        {
          headers: {
            Authorization: `Bearer ${config.credentials.VAPI_API_KEY}`,
          },
          signal: AbortSignal.timeout(15000),
          redirect: "error",
        },
      );
      if (!response.ok) throw new Error("Provider unavailable");
      const call = await response.json();
      if (call.id !== row.provider_id)
        throw new Error("Provider call identity mismatch");
      if (call.status !== "ended") continue;
      const milliseconds =
        Date.parse(call.endedAt) - Date.parse(call.startedAt);
      await handleVapi(db, config, {
        message: {
          type: "end-of-call-report",
          call: { id: row.provider_id },
          analysis: call.analysis,
          cost: call.cost,
          endedReason: call.endedReason,
          durationSeconds:
            Number.isFinite(milliseconds) && milliseconds >= 0
              ? milliseconds / 1000
              : undefined,
        },
      });
      recovered++;
    } catch {
      await db
        .prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)")
        .run(
          randomUUID(),
          "voice_reconciliation",
          "failed",
          "Final call report could not be recovered; inspect missing reports",
          new Date().toISOString(),
        );
    }
  }
  return { checked: rows.length, recovered };
}
