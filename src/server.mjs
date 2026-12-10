import { runPostgresBackup } from "./postgres-backup.mjs";
import {
  consumeLimit,
  claimWebhook,
  completeWebhook,
  releaseWebhook,
  acquireJobLease,
  releaseJobLease,
} from "./security.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { openDatabase, transaction } from "./db.mjs";
import { createClerkClient } from "@clerk/backend";
import { register, login, sessionFor, sessionCookie } from "./auth.mjs";
import { clerkSessionFor } from "./clerk-auth.mjs";
import {
  AppError,
  fail,
  object,
  text,
  hash,
  getProfile,
  updateProfile,
  extractProfile,
  approveProfile,
  availability,
  createCallback,
  changeCallback,
  createBlock,
  idempotent,
  ownerCommand,
  reception,
  callbacksFor,
  callsFor,
} from "./domain.mjs";
import {
  newLink,
  validTwilioSignature,
  handleWhatsApp,
  handleVapi,
} from "./webhooks.mjs";
import { buildAssistant } from "./assistant.mjs";
import {
  transcribeAudio,
  transcribeWhatsAppMedia,
  audioTypes,
} from "./transcription.mjs";
import { extractWithAI } from "./ai.mjs";
import {
  bootstrapOperator,
  provisionBusiness,
  inviteOwner,
  acceptInvite,
  ownerBusiness,
  changeBusiness,
  assignNumber,
  usageFor,
  operatorState,
  operationsStatus,
  audit,
} from "./control.mjs";
import {
  initializeDelivery,
  processDeliveries,
  deliveryStatus,
  preferencesFor,
  whatsappRecipient,
  changeWhatsappRecipient,
  retryDelivery,
  resolveUncertain,
} from "./delivery.mjs";
import { operationsStatus as storageOperationsStatus } from "./operations.mjs";
import { exportBusiness, applyRetention } from "./privacy.mjs";
import { reconcileCalls, startBrowserCall, endBrowserCall } from "./voice.mjs";

import {
  publicPages,
  renderPublicDocument,
  renderAppDocument,
  renderNotFoundDocument,
  siteOrigin,
  sitemap,
  robots,
} from "./public-pages.mjs";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) fail(413, "Die Datei oder Nachricht ist zu groß.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function jsonBody(request) {
  if (!(request.headers["content-type"] || "").startsWith("application/json"))
    fail(415, "Bitte JSON-Daten senden.");
  try {
    return object(
      JSON.parse((await readBody(request, 128000)).toString("utf8")),
    );
  } catch (error) {
    if (error instanceof AppError) throw error;
    fail(400, "Die JSON-Daten sind ungültig.");
  }
}
function secretMatches(actual, expected) {
  if (typeof actual !== "string" || typeof expected !== "string") return false;
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
async function getState(db, tenantId, config) {
  const row = await db
    .prepare(
      "SELECT id,name,owner_phone,phone_verified,created_at FROM businesses WHERE id=?",
    )
    .get(tenantId);
  const assignment = await db
    .prepare("SELECT number FROM number_assignments WHERE tenant_id=?")
    .get(tenantId);
  const link = await db
    .prepare("SELECT sender FROM whatsapp_links WHERE tenant_id=?")
    .get(tenantId);
  const recipient = await whatsappRecipient(db, tenantId);
  const whatsappLinked =
    recipient.verified === 1 && link?.sender === `whatsapp:${recipient.phone}`;
  const profile = await getProfile(db, tenantId);
  const service = await db
    .prepare("SELECT status FROM business_access WHERE tenant_id=?")
    .get(tenantId);
  return {
    business: {
      id: row.id,
      name: row.name,
      phone: row.owner_phone,
      phoneVerified: Boolean(row.phone_verified),
      createdAt: row.created_at,
    },
    profile,
    service,
    usage: await usageFor(db, tenantId),
    whatsapp: {
      ...(await preferencesFor(db, tenantId)),
      recipient: recipient.phone,
      linked: whatsappLinked,
      senderNumber: config.whatsappSenderNumber || null,
      webhookEnabled: config.whatsappEnabled === true,
      deliveryEnabled: config.deliveryEnabled === true,
      templateConfigured: /^HX[a-fA-F0-9]{32}$/.test(
        config.whatsappTemplateSid || "",
      ),
      templateApproved: config.whatsappTemplateApproved === true,
    },
    calls: await callsFor(db, tenantId),
    callbacks: await callbacksFor(db, tenantId),
    blocks: await db
      .prepare(
        "SELECT id,start,end,reason FROM blocks WHERE tenant_id=? ORDER BY start",
      )
      .all(tenantId),
    messages: await db
      .prepare(
        "SELECT id,direction,text,source,created_at AS createdAt FROM messages WHERE tenant_id=? ORDER BY created_at,id LIMIT 200",
      )
      .all(tenantId),
    outbox: await db
      .prepare(
        "SELECT id,kind,state,detail,created_at AS createdAt FROM outbox WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100",
      )
      .all(tenantId),
    integration: {
      voice: assignment
        ? config.voiceEnabled
          ? "enabled_not_verified"
          : "assigned_not_verified"
        : "not_connected",
      whatsapp: whatsappLinked
        ? config.deliveryEnabled
          ? "linked_delivery_enabled"
          : "linked_delivery_disabled"
        : "not_connected",
      externalCalendar: "not_connected",
      delivery: config.deliveryEnabled ? "enabled" : "disabled",
      onboardingCall: "requires_authorization",
    },
    onboardingCalls: await db
      .prepare(
        "SELECT id,consent_at AS consentAt,status,detail FROM onboarding_calls WHERE tenant_id=? ORDER BY consent_at DESC",
      )
      .all(tenantId),
    voiceConsent: Boolean(
      (
        await db
          .prepare("SELECT allowed FROM voice_consents WHERE tenant_id=?")
          .get(tenantId)
      )?.allowed,
    ),
    forwarding: {
      businessNumber: profile.approved?.phone || profile.draft.phone || null,
      receptionistNumber: assignment?.number || null,
      status: (
        await db
          .prepare(
            "SELECT acceptance_at FROM forwarding_checks WHERE tenant_id=?",
          )
          .get(tenantId)
      )?.acceptance_at
        ? "operator_recorded_acceptance"
        : "not_verified",
      checks:
        (await db
          .prepare(
            "SELECT previous_settings AS previousSettings,instructions,acceptance_at AS acceptanceAt,rollback_at AS rollbackAt FROM forwarding_checks WHERE tenant_id=?",
          )
          .get(tenantId)) || null,
      notice:
        "Kopieren, direkte Anrufe und Simulationen verifizieren keine Rufumleitung.",
    },
  };
}
export async function createApp(config, { voiceFetch = fetch } = {}) {
  const db = await openDatabase(config.databasePath);
  const clerkClient = config.clerkSecretKey
    ? createClerkClient({ secretKey: config.clerkSecretKey })
    : null;
  if (db.dialect !== "postgres") await initializeDelivery(db);
  try {
    await bootstrapOperator(db, config);
  } catch (error) {
    db.close();
    throw error;
  }
  let deliveryRun = null;
  const deliveryTimer =
    !config.serverless && config.deliveryEnabled
      ? setInterval(async () => {
          if (deliveryRun) return;
          deliveryRun = processDeliveries(db, config)
            .catch(async () => {
              await db
                .prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)")
                .run(
                  randomUUID(),
                  "delivery_worker",
                  "failed",
                  "Delivery worker failed; inspect queued jobs",
                  new Date().toISOString(),
                );
            })
            .finally(() => {
              deliveryRun = null;
            });
        }, config.deliveryIntervalMs || 5000)
      : null;
  deliveryTimer?.unref();
  let maintenanceRun = null;
  const maintenanceTimer = config.serverless
    ? null
    : setInterval(async () => {
        if (maintenanceRun) return;
        maintenanceRun = reconcileCalls(db, config)
          .catch(async () => {
            await db
              .prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)")
              .run(
                randomUUID(),
                "maintenance",
                "failed",
                "Voice reconciliation failed",
                new Date().toISOString(),
              );
          })
          .finally(() => {
            maintenanceRun = null;
          });
      }, 60000);
  maintenanceTimer?.unref();
  let baseOrigin = `http://127.0.0.1:${config.port}`;
  const limit = (key, maximum, window = 60000) =>
    consumeLimit(db, key, maximum, window);
  const handler = async (request, response) => {
    const send = (status, data, headers = {}) => {
      response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
        "X-Robots-Tag": "noindex, nofollow",
        ...headers,
      });
      response.end(JSON.stringify(data));
    };
    try {
      const url = new URL(request.url, baseOrigin),
        method = request.method;
      let path = url.pathname;
      const remote = request.socket.remoteAddress?.replace(/^::ffff:/, "");
      let clientIP = config.serverless
        ? request.headers["x-vercel-forwarded-for"]?.split(",")[0].trim()
        : remote;
      if (!clientIP || !isIP(clientIP)) clientIP = remote || "unknown";
      if (config.trustedProxyAddresses?.includes(remote)) {
        const forwarded = request.headers["x-forwarded-for"]
          ?.split(",")
          .at(-1)
          .trim();
        if (forwarded && isIP(forwarded)) clientIP = forwarded;
      }
      await limit(`all:${clientIP}`, 600);
      const isHook = path.startsWith("/webhooks/");
      if (isHook) {
        if (method !== "POST") fail(405, "Diese Schnittstelle erwartet POST.");
        await limit(`hooks:${request.socket.remoteAddress}`, 120);
        if (path === "/webhooks/vapi") {
          if (
            !secretMatches(
              request.headers["x-vapi-secret"],
              config.webhookSecret,
            )
          )
            fail(403, "Ungültige Webhook-Signatur.");
          return send(
            200,
            await handleVapi(db, config, await jsonBody(request)),
          );
        }
        if (
          path === "/webhooks/whatsapp" ||
          path === "/webhooks/whatsapp/status"
        ) {
          if (
            !config.whatsappEnabled ||
            !config.publicOrigin.startsWith("https://") ||
            !/^\+[1-9]\d{7,14}$/.test(config.whatsappSenderNumber || "") ||
            !config.credentials.TWILIO_ACCOUNT_SID
          )
            fail(
              503,
              "WhatsApp ist noch nicht mit einem geprüften Absender verbunden.",
            );
          if (
            !(request.headers["content-type"] || "").startsWith(
              "application/x-www-form-urlencoded",
            )
          )
            fail(415, "Ungültiges Webhook-Format.");
          const form = new URLSearchParams(
            (await readBody(request, 64000)).toString("utf8"),
          );
          if ([...form.keys()].some((key) => form.getAll(key).length !== 1))
            fail(400, "Doppelte Webhook-Parameter sind ungültig.");
          const params = Object.fromEntries(form);
          if (
            !validTwilioSignature(
              `${config.publicOrigin.replace(/\/$/, "")}${path}`,
              params,
              request.headers["x-twilio-signature"],
              config.credentials.TWILIO_AUTH_TOKEN,
            )
          )
            fail(403, "Ungültige Webhook-Signatur.");
          const isStatus = path.endsWith("/status");
          const boundAddress = isStatus ? params.From : params.To;
          if (
            params.AccountSid !== config.credentials.TWILIO_ACCOUNT_SID ||
            !/^whatsapp:\+[1-9]\d{7,14}$/.test(params.From || "") ||
            !/^whatsapp:\+[1-9]\d{7,14}$/.test(params.To || "") ||
            boundAddress !== `whatsapp:${config.whatsappSenderNumber}`
          )
            fail(
              403,
              "Webhook-Konto, Nachrichtenkanal oder WhatsApp-Ziel stimmen nicht überein.",
            );
          await limit(`sender:${params.From || params.MessageSid}`, 30);
          if (path.endsWith("/status"))
            return send(200, await deliveryStatus(db, params));
          const eventId = text(params.MessageSid, "Nachrichten-ID", 100),
            digest = hash(
              JSON.stringify(
                Object.fromEntries(
                  Object.keys(params)
                    .sort()
                    .map((key) => [key, params[key]]),
                ),
              ),
            );
          let claim;
          const deadline = Date.now() + 25000;
          while (!claim) {
            try {
              claim = await claimWebhook(
                db,
                "twilio-whatsapp",
                eventId,
                digest,
              );
            } catch (error) {
              if (error.status !== 503 || Date.now() >= deadline) throw error;
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
          }
          if (!claim.duplicate) {
            try {
              let audioResult = null;
              const linked = await db
                .prepare("SELECT tenant_id FROM whatsapp_links WHERE sender=?")
                .get(params.From);
              const duplicate = await db
                .prepare(
                  "SELECT event_id FROM webhook_events WHERE provider='twilio-whatsapp' AND event_id=?",
                )
                .get(eventId);
              if (
                !duplicate &&
                Number(params.NumMedia || 0) > 0 &&
                linked &&
                (
                  await db
                    .prepare(
                      "SELECT allowed FROM voice_consents WHERE tenant_id=?",
                    )
                    .get(linked.tenant_id)
                )?.allowed
              ) {
                try {
                  audioResult = await transcribeWhatsAppMedia(config, params);
                } catch (error) {
                  audioResult = {
                    error:
                      error instanceof AppError
                        ? error.message
                        : "Die Sprachnachricht konnte nicht transkribiert werden. Bitte Text senden.",
                  };
                }
              }
              await transaction(db, async () => {
                await handleWhatsApp(db, config, params, audioResult);
                await completeWebhook(db, claim);
              });
            } catch (error) {
              await releaseWebhook(db, claim);
              throw error;
            }
          }
          response.writeHead(200, {
            "Content-Type": "text/xml",
            "Cache-Control": "no-store",
          });
          response.end("<Response/>");
          return;
        }
        fail(404, "Webhook nicht gefunden.");
      }
      if (path === "/api/internal/maintenance" && method === "GET") {
        if (
          !config.cronSecret ||
          !secretMatches(
            request.headers.authorization,
            `Bearer ${config.cronSecret}`,
          )
        )
          fail(403, "Cron-Zugang fehlt.");
        const lease = await acquireJobLease(db, "maintenance", 360000);
        if (!lease)
          return send(200, { skipped: true, reason: "already_running" });
        try {
          const result = {};
          const phases = {
            backup: () =>
              db.dialect === "postgres"
                ? runPostgresBackup(db, config)
                : { disabled: true },
            calls: () => reconcileCalls(db, config, { batchSize: 5 }),
            delivery: () =>
              processDeliveries(db, { ...config, deliveryBatchSize: 5 }),
          };
          for (const [phase, run] of Object.entries(phases)) {
            try {
              result[phase] = await run();
            } catch {
              result[phase] = { failed: true };
              await db
                .prepare("INSERT INTO operation_events VALUES(?,?,?,?,?)")
                .run(
                  randomUUID(),
                  `maintenance_${phase}`,
                  "failed",
                  "Scheduled phase failed; other phases continue",
                  new Date().toISOString(),
                );
            }
          }
          await db
            .prepare("DELETE FROM rate_limits WHERE reset_at<?")
            .run(Date.now());
          await db
            .prepare(
              "DELETE FROM webhook_inbox WHERE completed=1 AND lease_until<?",
            )
            .run(Date.now() - 7 * 86400000);
          await releaseJobLease(db, lease, result);
          return send(
            Object.values(result).some((phase) => phase.failed) ? 503 : 200,
            result,
          );
        } catch (error) {
          await releaseJobLease(db, lease, "failed");
          throw error;
        }
      }
      const allowedHosts = new Set([
        new URL(baseOrigin).host,
        new URL(baseOrigin).host.replace("127.0.0.1", "localhost"),
      ]);
      if (config.publicOrigin)
        allowedHosts.add(new URL(config.publicOrigin).host);
      if (config.deploymentOrigin)
        allowedHosts.add(new URL(config.deploymentOrigin).host);
      if (!allowedHosts.has(request.headers.host))
        fail(403, "Unbekannter Host.");
      if (
        request.headers.origin &&
        ![
          baseOrigin,
          baseOrigin.replace("127.0.0.1", "localhost"),
          config.publicOrigin,
          config.deploymentOrigin,
        ].includes(request.headers.origin)
      )
        fail(403, "Diese Herkunft ist nicht zugelassen.");
      const pageNavigation =
        ["GET", "HEAD"].includes(method) &&
        path !== "/api" &&
        !path.startsWith("/api/") &&
        request.headers["sec-fetch-mode"] === "navigate" &&
        request.headers["sec-fetch-dest"] === "document";
      if (request.headers["sec-fetch-site"] === "cross-site" && !pageNavigation)
        fail(403, "Websiteübergreifende Anfrage abgewiesen.");
      if (
        config.production &&
        !["GET", "HEAD"].includes(method) &&
        ![config.publicOrigin, config.deploymentOrigin]
          .filter(Boolean)
          .includes(request.headers.origin)
      )
        fail(403, "Für Änderungen ist die sichere Anwendung erforderlich.");
      if (path === "/api/health" && method === "GET")
        return send(200, {
          ok: true,
          mode: config.production ? "production" : "local",
          externalCalls: !!config.voiceEnabled,
          externalMessages: !!config.deliveryEnabled,
          numberMutations: false,
          audioTranscription: "explicit_upload_consent",
          aiText: "explicit_transfer_consent",
        });
      if (path === "/api/ready" && method === "GET") {
        const healthy =
          (await db.prepare("SELECT 1 AS healthy").get()).healthy === 1;
        return send(healthy ? 200 : 503, {
          ok: healthy,
          liveIntegrations: "not_verified",
        });
      }
      if (path === "/api/monitor" && method === "GET") {
        if (
          !config.monitoringToken ||
          !secretMatches(
            request.headers.authorization,
            `Bearer ${config.monitoringToken}`,
          )
        )
          fail(403, "Monitoring-Zugang fehlt.");
        const status = {
          ...(await operationsStatus(db, config)),
          storage: await storageOperationsStatus(db, config),
        };
        const degraded =
          status.staleCalls > 0 ||
          status.databaseIntegrity !== "ok" ||
          status.deliveryStates.some((row) =>
            ["failed", "uncertain"].includes(row.state),
          ) ||
          !status.storage.database.ok ||
          status.storage.storage.lowSpace ||
          status.storage.backup.failed ||
          status.storage.backup.stale ||
          status.storage.backup.offHostStale;
        return send(degraded ? 503 : 200, { ok: !degraded, ...status });
      }
      if (path === "/api/auth/config" && method === "GET")
        return send(200, {
          publishableKey: config.clerkPublishableKey || null,
        });
      const session = request.headers.authorization?.startsWith("Bearer ")
        ? clerkClient
          ? await clerkSessionFor(
              request,
              db,
              clerkClient,
              config.clerkSecretKey,
              config.production
                ? [config.publicOrigin, config.deploymentOrigin].filter(Boolean)
                : [
                    config.publicOrigin,
                    baseOrigin,
                    baseOrigin.replace("127.0.0.1", "localhost"),
                  ].filter(Boolean),
              config.adminEmail,
            )
          : null
        : await sessionFor(db, request);
      if (path === "/api/session" && method === "GET")
        return send(
          200,
          session
            ? {
                user: session.user,
                csrfToken: session.csrfToken,
                authMethod: session.authMethod || "local",
                enrollmentMode: config.privateEnrollment ? "private" : "public",
              }
            : {
                user: null,
                enrollmentMode: config.privateEnrollment ? "private" : "public",
              },
        );
      if (
        [
          "/api/auth/register",
          "/api/auth/login",
          "/api/auth/accept-invite",
        ].includes(path) &&
        method === "POST"
      ) {
        await limit(`auth:${clientIP}`, 12, 15 * 60000);
        if (path.endsWith("register") && config.privateEnrollment)
          fail(403, "Der Zugang ist nur mit persönlicher Einladung möglich.");
        const input = await jsonBody(request);
        const result = path.endsWith("register")
          ? await register(db, input)
          : path.endsWith("accept-invite")
            ? await acceptInvite(db, input)
            : await login(db, input);
        return send(
          path.endsWith("register") ? 201 : 200,
          { user: result.user, csrfToken: result.csrfToken },
          { "Set-Cookie": sessionCookie(result.token, config.production) },
        );
      }
      if (path.startsWith("/api/")) {
        if (!session) fail(401, "Bitte zuerst anmelden.");
        let tenantId = session.tenantId;
        if (
          !["GET", "HEAD"].includes(method) &&
          session.authMethod !== "clerk" &&
          !secretMatches(request.headers["x-csrf-token"], session.csrfToken)
        )
          fail(
            403,
            "Die Sitzung muss neu geladen werden. CSRF-Prüfung fehlgeschlagen.",
          );
        if (path === "/api/operator" || path.startsWith("/api/operator/")) {
          if (session.user.role !== "operator")
            fail(403, "Nur der Betreiber kann diese Aktion ausführen.");
          if (path === "/api/operator" && method === "GET") {
            const state = await operatorState(db, config);
            state.operations.storage = await storageOperationsStatus(
              db,
              config,
            );
            return send(200, state);
          }
          if (path === "/api/operator/retention" && method === "POST") {
            const input = await jsonBody(request);
            if (input.confirm !== "DELETE_EXPIRED_CONTENT")
              fail(
                400,
                "Löschung abgelaufener Inhalte muss ausdrücklich bestätigt werden.",
              );
            const result = await applyRetention(db);
            await audit(
              db,
              session.tenantId,
              null,
              "retention_run",
              JSON.stringify(result),
            );
            return send(200, result);
          }
          if (path === "/api/operator/businesses" && method === "POST") {
            const result = await provisionBusiness(
              db,
              config,
              session.tenantId,
              await jsonBody(request),
            );
            return send(201, result);
          }
          const businessPath = path.match(
            /^\/api\/operator\/businesses\/([a-f0-9-]{36})(?:\/(.+))?$/,
          );
          if (businessPath) {
            tenantId = businessPath[1];
            await ownerBusiness(db, tenantId);
            const action = businessPath[2];
            if (!action && method === "PATCH")
              return send(
                200,
                await changeBusiness(
                  db,
                  session.tenantId,
                  tenantId,
                  await jsonBody(request),
                ),
              );
            if (action === "invite" && method === "POST") {
              if (!clerkClient)
                return send(
                  201,
                  await inviteOwner(db, config, session.tenantId, tenantId),
                );
              const owner = await ownerBusiness(db, tenantId);
              if (!owner.owner_email)
                fail(409, "Für diesen Betrieb fehlt eine E-Mail-Adresse.");
              const invitation = await clerkClient.invitations.createInvitation(
                {
                  emailAddress: owner.owner_email,
                  redirectUrl: `${config.publicOrigin || `http://${request.headers.host}`}/accept-invitation`,
                  ignoreExisting: true,
                  publicMetadata: { tenantId },
                },
              );
              await audit(
                db,
                session.tenantId,
                tenantId,
                "clerk_owner_invitation",
                invitation.id,
              );
              return send(201, {
                url: invitation.url,
                expiresAt: new Date(
                  invitation.createdAt + 30 * 86400000,
                ).toISOString(),
              });
            }
            if (action === "number" && method === "PUT")
              return send(
                200,
                await assignNumber(
                  db,
                  session.tenantId,
                  tenantId,
                  await jsonBody(request),
                ),
              );
            if (action === "forwarding" && method === "PUT") {
              const input = await jsonBody(request);
              const previous = text(
                input.previousSettings,
                "Bisherige Rufumleitung",
                4000,
              );
              const instructions = text(input.instructions, "Anleitung", 4000);
              await db
                .prepare(
                  `INSERT INTO forwarding_checks VALUES(?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET
                previous_settings=excluded.previous_settings,instructions=excluded.instructions,
                acceptance_at=excluded.acceptance_at,rollback_at=excluded.rollback_at,updated_at=excluded.updated_at`,
                )
                .run(
                  tenantId,
                  previous,
                  instructions,
                  input.accepted === true ? new Date().toISOString() : null,
                  input.rollbackTested === true
                    ? new Date().toISOString()
                    : null,
                  new Date().toISOString(),
                );
              await audit(
                db,
                session.tenantId,
                tenantId,
                "forwarding_record",
                "Operator recorded customer carrier checks; no carrier change performed",
              );
              return send(200, { ok: true });
            }
            if (
              !/^(state|export|profile(?:\/(?:approve|extract))?|voice\/transcribe|callbacks(?:\/[a-f0-9-]{36})?|availability|blocks(?:\/[a-f0-9-]{36})?|demo\/(?:reception|whatsapp|voice(?:\/end)?)|assistant|whatsapp\/(?:link|recipient))$/.test(
                action || "",
              )
            )
              fail(404, "Betreiberaktion nicht gefunden.");
            path = `/api/${action}`;
            if (!["GET", "HEAD"].includes(method))
              await audit(
                db,
                session.tenantId,
                tenantId,
                "assisted_update",
                action,
              );
          } else {
            const retryPath = path.match(
              /^\/api\/operator\/outbox\/([a-f0-9-]{36})\/(retry|resolve)$/,
            );
            if (!retryPath || method !== "POST")
              fail(404, "Betreiberaktion nicht gefunden.");
            const item = await db
              .prepare("SELECT tenant_id FROM outbox WHERE id=?")
              .get(retryPath[1]);
            if (!item) fail(404, "Zustellauftrag nicht gefunden.");
            try {
              const result =
                retryPath[2] === "retry"
                  ? await retryDelivery(db, item.tenant_id, retryPath[1])
                  : await resolveUncertain(
                      db,
                      item.tenant_id,
                      retryPath[1],
                      await jsonBody(request),
                    );
              await audit(
                db,
                session.tenantId,
                item.tenant_id,
                `delivery_${retryPath[2]}`,
                retryPath[1],
              );
              return send(200, result || { ok: true });
            } catch (error) {
              if (Number.isInteger(error.status))
                fail(error.status, error.message);
              throw error;
            }
          }
        } else if (
          session.user.role === "operator" &&
          !["/api/auth/logout"].includes(path)
        )
          fail(
            400,
            "Bitte zuerst einen Betrieb in der Betreiberübersicht wählen.",
          );
        if (path === "/api/auth/logout" && method === "POST") {
          await db
            .prepare("DELETE FROM sessions WHERE token_hash=?")
            .run(session.tokenHash);
          return send(
            200,
            { ok: true },
            {
              "Set-Cookie":
                "empfang_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
            },
          );
        }
        if (path === "/api/state" && method === "GET")
          return send(200, await getState(db, tenantId, config));
        if (path === "/api/export" && method === "GET")
          return send(200, await exportBusiness(db, tenantId));
        if (path === "/api/profile" && method === "PATCH") {
          const input = await jsonBody(request);
          return send(
            200,
            await transaction(
              db,
              async () =>
                await updateProfile(
                  db,
                  tenantId,
                  input.version,
                  input.patch,
                  "web",
                ),
            ),
          );
        }
        if (path === "/api/profile/extract" && method === "POST") {
          const input = await jsonBody(request);
          if (input.mode === "ai") {
            await limit(`ai-extract:${tenantId}`, 20, 3600000);
            return send(200, await extractWithAI(db, config, tenantId, input));
          }
          if (input.mode && input.mode !== "rule_based")
            fail(400, "Unbekannter Auswertungsmodus.");
          return send(
            200,
            await transaction(
              db,
              async () => await extractProfile(db, tenantId, input.text, "web"),
            ),
          );
        }
        if (path === "/api/profile/approve" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            await transaction(
              db,
              async () => await approveProfile(db, tenantId, input.version),
            ),
          );
        }
        if (path === "/api/availability" && method === "GET")
          return send(
            200,
            await availability(db, tenantId, url.searchParams.get("date")),
          );
        if (path === "/api/callbacks" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            201,
            await idempotent(
              db,
              tenantId,
              "callback",
              input.idempotencyKey,
              input,
              async () => await createCallback(db, tenantId, input),
            ),
          );
        }
        const callbackPath = path.match(/^\/api\/callbacks\/([\da-f-]{36})$/);
        if (callbackPath && method === "PATCH") {
          const input = await jsonBody(request);
          return send(
            200,
            await transaction(
              db,
              async () =>
                await changeCallback(
                  db,
                  tenantId,
                  callbackPath[1],
                  input.status,
                ),
            ),
          );
        }
        if (path === "/api/blocks" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            201,
            await transaction(
              db,
              async () => await createBlock(db, tenantId, input),
            ),
          );
        }
        const blockPath = path.match(/^\/api\/blocks\/([\da-f-]{36})$/);
        if (blockPath && method === "DELETE") {
          const result = await db
            .prepare("DELETE FROM blocks WHERE tenant_id=? AND id=?")
            .run(tenantId, blockPath[1]);
          if (!result.changes) fail(404, "Sperrzeit nicht gefunden.");
          return send(200, { ok: true });
        }
        if (path === "/api/demo/voice" && method === "POST") {
          await jsonBody(request);
          await limit(`browser-voice:${tenantId}`, 6);
          return send(
            201,
            await startBrowserCall(db, config, tenantId, {
              fetchImpl: voiceFetch,
            }),
          );
        }
        if (path === "/api/demo/voice/end" && method === "POST")
          return send(
            200,
            await endBrowserCall(db, tenantId, await jsonBody(request)),
          );
        if (path === "/api/demo/reception" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            await idempotent(
              db,
              tenantId,
              "reception",
              input.idempotencyKey,
              input,
              async () => await reception(db, tenantId, input),
            ),
          );
        }
        if (path === "/api/demo/whatsapp" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            await idempotent(
              db,
              tenantId,
              "owner-command",
              input.idempotencyKey,
              input,
              async () => await ownerCommand(db, tenantId, input.text),
            ),
          );
        }
        if (path === "/api/whatsapp/recipient" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            await transaction(
              db,
              async () =>
                await changeWhatsappRecipient(db, tenantId, input.phone),
            ),
          );
        }
        if (path === "/api/whatsapp/link" && method === "POST")
          return send(
            200,
            await transaction(
              db,
              async () => await newLink(db, tenantId, config),
            ),
          );
        if (path === "/api/onboarding-call" && method === "POST") {
          const input = await jsonBody(request);
          if (input.consent !== true)
            fail(
              422,
              "Ein Einrichtungsanruf benötigt Ihre ausdrückliche Zustimmung.",
            );
          const result = await idempotent(
            db,
            tenantId,
            "onboarding-call",
            input.idempotencyKey,
            input,
            async () => {
              const id = randomUUID(),
                consentAt = new Date().toISOString();
              const detail =
                "Zustimmung gespeichert. Kein Anruf gestartet. Die Telefonverbindung und die ausdrückliche Freigabe des echten Anrufs stehen noch aus.";
              await db
                .prepare("INSERT INTO onboarding_calls VALUES(?,?,?,?,?)")
                .run(
                  id,
                  tenantId,
                  consentAt,
                  "awaiting_connection_and_authorization",
                  detail,
                );
              return {
                id,
                consentAt,
                status: "awaiting_connection_and_authorization",
                detail,
              };
            },
          );
          return send(201, result);
        }
        if (path === "/api/assistant" && method === "GET") {
          const profile = (await getProfile(db, tenantId)).approved;
          if (!profile) fail(409, "Bitte zuerst das Betriebsprofil freigeben.");
          const assistant = buildAssistant(
            profile,
            config.credentials.ELEVENLABS_VOICE_ID,
          );
          return send(200, {
            assistant: {
              firstMessage: assistant.firstMessage,
              conversationRules: assistant.model.messages[0].content,
              capabilities: [
                "Freigegebenes Betriebswissen",
                "Interne Rückruffenster prüfen",
                "Vorläufige Rückrufanfrage erfassen",
                "Deutsche Zusammenfassung",
              ],
            },
            notice:
              "Gesprächsvorschau. Kein Anruf gestartet. Anbieter-Konfiguration bleibt auf dem Server.",
          });
        }
        if (path === "/api/voice/transcribe" && method === "POST") {
          await limit(`transcribe:${tenantId}`, 10, 3600000);
          if (request.headers["x-audio-consent"] !== "true")
            fail(
              422,
              "Bitte der Übertragung dieser Aufnahme an den Transkriptionsanbieter ausdrücklich zustimmen.",
            );
          const contentType = (request.headers["content-type"] || "").split(
            ";",
          )[0];
          if (!audioTypes.includes(contentType))
            fail(415, "Dieses Audioformat wird nicht unterstützt.");
          const audio = await readBody(request, 10 * 1024 * 1024);
          return send(200, await transcribeAudio(config, audio, contentType));
        }
        fail(404, "Schnittstelle nicht gefunden.");
      }
      if (!["GET", "HEAD"].includes(method))
        fail(405, "Diese Seite unterstützt nur GET.");
      const publicRoot = resolve("public"),
        requested = decodeURIComponent(path);
      if (requested.split(/[\\/]/).some((part) => part.startsWith(".")))
        fail(404, "Datei nicht gefunden.");
      const origin = siteOrigin(config);
      if (requested === "/robots.txt" || requested === "/sitemap.xml") {
        response.writeHead(200, {
          "Content-Type":
            requested === "/robots.txt"
              ? "text/plain; charset=utf-8"
              : "application/xml; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(
          method === "HEAD"
            ? undefined
            : requested === "/robots.txt"
              ? robots(origin)
              : sitemap(origin),
        );
        return;
      }
      const canonicalPath =
        requested === "/index.html"
          ? "/"
          : requested.replace(/\/$|\.html$/, "");
      if (
        canonicalPath !== requested &&
        Object.hasOwn(publicPages, canonicalPath)
      ) {
        response.writeHead(308, { Location: canonicalPath });
        response.end();
        return;
      }
      const publicPage = Object.hasOwn(publicPages, requested);
      const appPage = ["/login", "/admin", "/accept-invitation"].includes(
        requested,
      );
      const designPage = ["/hero-options", "/hero-options/"].includes(
        requested,
      );
      const relative = designPage
        ? "/hero-options.html"
        : publicPage || appPage
          ? "/index.html"
          : requested;
      const file = resolve(publicRoot, `.${relative}`);
      if (
        !file.startsWith(`${publicRoot}${sep}`) ||
        (!mime[extname(file)] && extname(file))
      )
        fail(404, "Datei nicht gefunden.");
      let content,
        status = 200,
        contentType = mime[extname(file)];
      if (!extname(file)) status = 404;
      else {
        try {
          content = await readFile(file);
          if (publicPage)
            content = renderPublicDocument(
              content.toString(),
              requested,
              origin,
            );
          else if (appPage) content = renderAppDocument(content.toString());
        } catch (error) {
          if (error.code !== "ENOENT" && error.code !== "EISDIR") throw error;
          status = 404;
        }
      }
      if (status === 404) {
        contentType = "text/html; charset=utf-8";
        content = renderNotFoundDocument(
          await readFile(resolve(publicRoot, "index.html"), "utf8"),
        );
      }
      response.writeHead(status, {
        "Content-Type": contentType,
        ...(!publicPage &&
        (contentType?.startsWith("text/html") || status === 404)
          ? { "X-Robots-Tag": "noindex, nofollow" }
          : {}),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": [
          "default-src 'self'",
          `script-src 'self' ${config.clerkFrontendOrigin} https://challenges.cloudflare.com https://*.protect.clerk.com`,
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: https://img.clerk.com",
          "media-src 'self' blob:",
          `connect-src 'self' wss://api.vapi.ai wss://*.vapi.ai ${config.clerkFrontendOrigin} https://*.protect.clerk.com:* https://clerk-telemetry.com https://*.clerk-telemetry.com`,
          "worker-src 'self' blob:",
          "frame-src 'self' https://challenges.cloudflare.com https://*.protect.clerk.com",
          "frame-ancestors 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join("; "),
        "Permissions-Policy": "microphone=(self)",
        "Referrer-Policy": "same-origin",
      });
      response.end(method === "HEAD" ? undefined : content);
    } catch (error) {
      if (response.headersSent) {
        response.end();
        return;
      }
      send(error instanceof AppError ? error.status : 500, {
        error:
          error instanceof AppError
            ? error.message
            : "Die Anfrage konnte nicht verarbeitet werden. Bitte erneut versuchen.",
      });
    }
  };
  const server = createServer(handler);
  return {
    db,
    server,
    handler,
    async listen(port = config.port) {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, config.host || "127.0.0.1", resolve);
      });
      baseOrigin = `http://127.0.0.1:${server.address().port}`;
      return baseOrigin;
    },
    async close() {
      if (deliveryTimer) clearInterval(deliveryTimer);
      clearInterval(maintenanceTimer);
      if (deliveryRun) await deliveryRun;
      if (maintenanceRun) await maintenanceRun;
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}
