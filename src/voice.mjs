import { randomUUID } from "node:crypto";
import { handleVapi } from "./webhooks.mjs";

export async function reconcileCalls(db, config, { fetchImpl = fetch } = {}) {
  if (!config.voiceEnabled || !config.credentials.VAPI_API_KEY)
    return { checked: 0, disabled: true };
  const before = new Date(
    Date.now() - ((config.maxCallDurationSeconds || 600) + 300) * 1000,
  ).toISOString();
  const rows = db
    .prepare(
      "SELECT provider_id FROM calls WHERE source='vapi' AND (status='report_missing' OR (status='in_progress' AND created_at<?)) LIMIT 20",
    )
    .all(before);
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
      handleVapi(db, config, {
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
      db.prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)").run(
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
