import { transaction } from "./db.mjs";
import { getProfile, callbacksFor } from "./domain.mjs";
import { whatsappRecipient } from "./delivery.mjs";

export async function exportBusiness(db, tenantId) {
  return {
    exportedAt: new Date().toISOString(),
    whatsappRecipient: await whatsappRecipient(db, tenantId),
    profile: await getProfile(db, tenantId),
    calls: await db
      .prepare(
        "SELECT id,caller_name AS callerName,caller_phone AS callerPhone,question,summary,data,source,status,created_at AS createdAt FROM calls WHERE tenant_id=? ORDER BY created_at,id",
      )
      .all(tenantId),
    callbacks: await callbacksFor(db, tenantId),
    profileHistory: await db
      .prepare(
        "SELECT version,profile,source,created_at AS createdAt FROM profile_history WHERE tenant_id=? ORDER BY version",
      )
      .all(tenantId),
    messages: await db
      .prepare(
        "SELECT direction,text,source,created_at AS createdAt FROM messages WHERE tenant_id=? ORDER BY created_at",
      )
      .all(tenantId),
    consent:
      (await db
        .prepare(
          "SELECT allowed,consent_at,revoked_at FROM delivery_preferences WHERE tenant_id=?",
        )
        .get(tenantId)) || null,
    notice:
      "Export contains personal data. Store securely. Credentials, passwords, sessions and invitation tokens are excluded.",
  };
}

export async function applyRetention(
  db,
  { at = Date.now(), contentDays = 30, eventDays = 90 } = {},
) {
  if (
    !Number.isInteger(contentDays) ||
    contentDays < 1 ||
    !Number.isInteger(eventDays) ||
    eventDays < contentDays
  )
    throw new Error("Invalid retention policy");
  const contentBefore = new Date(at - contentDays * 86400000).toISOString();
  const eventBefore = new Date(at - eventDays * 86400000).toISOString();
  return await transaction(db, async () => {
    await db
      .prepare(
        "DELETE FROM call_metrics WHERE call_id IN (SELECT id FROM calls WHERE created_at<? AND status<>'in_progress')",
      )
      .run(contentBefore);
    const calls = (
      await db
        .prepare(
          "DELETE FROM calls WHERE created_at<? AND status<>'in_progress'",
        )
        .run(contentBefore)
    ).changes;
    const messages = (
      await db
        .prepare("DELETE FROM messages WHERE created_at<?")
        .run(contentBefore)
    ).changes;
    const callbacks = (
      await db
        .prepare(
          "DELETE FROM callbacks WHERE created_at<? AND status IN ('cancelled','confirmed') AND end<?",
        )
        .run(contentBefore, contentBefore)
    ).changes;
    await db
      .prepare(
        `DELETE FROM idempotency WHERE (tenant_id,scope,key) IN
      (SELECT tenant_id,scope,key FROM idempotency_age WHERE created_at<?)`,
      )
      .run(contentBefore);
    await db
      .prepare(
        "UPDATE outbox SET payload='{}',state='expired',detail='Content removed by retention policy' WHERE created_at<? AND state<>'sending'",
      )
      .run(contentBefore);
    await db
      .prepare("DELETE FROM webhook_events WHERE created_at<?")
      .run(eventBefore);
    await db
      .prepare("DELETE FROM operator_audit WHERE created_at<?")
      .run(eventBefore);
    await db
      .prepare("DELETE FROM operation_events WHERE created_at<?")
      .run(eventBefore);
    await db
      .prepare("DELETE FROM delivery_receipts WHERE received_at<?")
      .run(at - eventDays * 86400000);
    await db.prepare("DELETE FROM sessions WHERE expires_at<?").run(at);
    await db.prepare("DELETE FROM invitations WHERE expires_at<?").run(at);
    await db.prepare("DELETE FROM link_codes WHERE expires_at<?").run(at);
    return { calls, messages, callbacks, contentBefore, eventBefore };
  });
}
