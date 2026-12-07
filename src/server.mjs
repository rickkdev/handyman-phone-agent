import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { openDatabase, transaction } from "./db.mjs";
import { register, login, sessionFor, sessionCookie } from "./auth.mjs";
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
  handleDeliveryStatus,
  handleVapi,
} from "./webhooks.mjs";
import { buildAssistant } from "./assistant.mjs";
import {
  transcribeAudio,
  transcribeWhatsAppMedia,
  audioTypes,
} from "./transcription.mjs";
import { extractWithAI } from "./ai.mjs";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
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
function getState(db, tenantId) {
  const row = db
    .prepare(
      "SELECT id,name,owner_phone,phone_verified,created_at FROM businesses WHERE id=?",
    )
    .get(tenantId);
  const assignment = db
    .prepare("SELECT number FROM number_assignments WHERE tenant_id=?")
    .get(tenantId);
  const link = db
    .prepare("SELECT sender FROM whatsapp_links WHERE tenant_id=?")
    .get(tenantId);
  const profile = getProfile(db, tenantId);
  return {
    business: {
      id: row.id,
      name: row.name,
      phone: row.owner_phone,
      phoneVerified: Boolean(row.phone_verified),
      createdAt: row.created_at,
    },
    profile,
    calls: callsFor(db, tenantId),
    callbacks: callbacksFor(db, tenantId),
    blocks: db
      .prepare(
        "SELECT id,start,end,reason FROM blocks WHERE tenant_id=? ORDER BY start",
      )
      .all(tenantId),
    messages: db
      .prepare(
        "SELECT id,direction,text,source,created_at AS createdAt FROM messages WHERE tenant_id=? ORDER BY created_at,id LIMIT 200",
      )
      .all(tenantId),
    outbox: db
      .prepare(
        "SELECT id,kind,state,detail,created_at AS createdAt FROM outbox WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100",
      )
      .all(tenantId),
    integration: {
      voice: assignment ? "assigned_not_verified" : "not_connected",
      whatsapp: link ? "linked_delivery_disabled" : "not_connected",
      externalCalendar: "not_connected",
      delivery: "disabled",
      onboardingCall: "requires_authorization",
    },
    onboardingCalls: db
      .prepare(
        "SELECT id,consent_at AS consentAt,status,detail FROM onboarding_calls WHERE tenant_id=? ORDER BY consent_at DESC",
      )
      .all(tenantId),
    voiceConsent: Boolean(
      db
        .prepare("SELECT allowed FROM voice_consents WHERE tenant_id=?")
        .get(tenantId)?.allowed,
    ),
    forwarding: {
      businessNumber: profile.approved?.phone || profile.draft.phone || null,
      receptionistNumber: assignment?.number || null,
      status: "not_verified",
      notice:
        "Kopieren, direkte Anrufe und Simulationen verifizieren keine Rufumleitung.",
    },
  };
}
export function createApp(config) {
  const db = openDatabase(config.databasePath);
  const limits = new Map();
  const whatsappInFlight = new Map();
  let baseOrigin = `http://127.0.0.1:${config.port}`;
  const limit = (key, maximum, window = 60000) => {
    const time = Date.now(),
      old = limits.get(key);
    const item =
      old && old.reset > time ? old : { reset: time + window, count: 0 };
    item.count++;
    limits.set(key, item);
    if (limits.size > 10000)
      for (const [key, value] of limits)
        if (value.reset < time) limits.delete(key);
    if (item.count > maximum)
      fail(429, "Zu viele Versuche. Bitte später erneut versuchen.");
  };
  const server = createServer(async (request, response) => {
    const send = (status, data, headers = {}) => {
      response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
        ...headers,
      });
      response.end(JSON.stringify(data));
    };
    try {
      const url = new URL(request.url, baseOrigin),
        path = url.pathname,
        method = request.method;
      limit(`all:${request.socket.remoteAddress}`, 600);
      const isHook = path.startsWith("/webhooks/");
      if (isHook) {
        if (method !== "POST") fail(405, "Diese Schnittstelle erwartet POST.");
        limit(`hooks:${request.socket.remoteAddress}`, 120);
        if (path === "/webhooks/vapi") {
          if (
            !secretMatches(
              request.headers["x-vapi-secret"],
              config.webhookSecret,
            )
          )
            fail(403, "Ungültige Webhook-Signatur.");
          return send(200, handleVapi(db, config, await jsonBody(request)));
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
          limit(`sender:${params.From || params.MessageSid}`, 30);
          if (path.endsWith("/status"))
            return send(200, handleDeliveryStatus(db, params));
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
          const existing = whatsappInFlight.get(eventId);
          if (existing) {
            if (existing.digest !== digest)
              fail(
                409,
                "Diese Nachrichten-ID wird bereits mit anderen Daten verarbeitet.",
              );
            await existing.promise;
          } else {
            const promise = (async () => {
              let audioResult = null;
              const linked = db
                .prepare("SELECT tenant_id FROM whatsapp_links WHERE sender=?")
                .get(params.From);
              const duplicate = db
                .prepare(
                  "SELECT event_id FROM webhook_events WHERE provider='twilio-whatsapp' AND event_id=?",
                )
                .get(eventId);
              if (
                !duplicate &&
                Number(params.NumMedia || 0) > 0 &&
                linked &&
                db
                  .prepare(
                    "SELECT allowed FROM voice_consents WHERE tenant_id=?",
                  )
                  .get(linked.tenant_id)?.allowed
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
              return handleWhatsApp(db, config, params, audioResult);
            })();
            whatsappInFlight.set(eventId, { digest, promise });
            try {
              await promise;
            } finally {
              whatsappInFlight.delete(eventId);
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
      const allowedHosts = new Set([
        new URL(baseOrigin).host,
        new URL(baseOrigin).host.replace("127.0.0.1", "localhost"),
      ]);
      if (config.publicOrigin)
        allowedHosts.add(new URL(config.publicOrigin).host);
      if (!allowedHosts.has(request.headers.host))
        fail(403, "Unbekannter Host.");
      if (
        request.headers.origin &&
        ![
          baseOrigin,
          baseOrigin.replace("127.0.0.1", "localhost"),
          config.publicOrigin,
        ].includes(request.headers.origin)
      )
        fail(403, "Diese Herkunft ist nicht zugelassen.");
      if (request.headers["sec-fetch-site"] === "cross-site")
        fail(403, "Websiteübergreifende Anfrage abgewiesen.");
      if (path === "/api/health" && method === "GET")
        return send(200, {
          ok: true,
          mode: "local",
          externalCalls: false,
          externalMessages: false,
          numberMutations: false,
          audioTranscription: "explicit_upload_consent",
          aiText: "explicit_transfer_consent",
        });
      const session = sessionFor(db, request);
      if (path === "/api/session" && method === "GET")
        return send(
          200,
          session
            ? { user: session.user, csrfToken: session.csrfToken }
            : { user: null },
        );
      if (
        ["/api/auth/register", "/api/auth/login"].includes(path) &&
        method === "POST"
      ) {
        limit(`auth:${request.socket.remoteAddress}`, 12, 15 * 60000);
        const input = await jsonBody(request);
        const result = path.endsWith("register")
          ? register(db, input)
          : login(db, input);
        return send(
          path.endsWith("register") ? 201 : 200,
          { user: result.user, csrfToken: result.csrfToken },
          { "Set-Cookie": sessionCookie(result.token, config.production) },
        );
      }
      if (path.startsWith("/api/")) {
        if (!session) fail(401, "Bitte zuerst anmelden.");
        const tenantId = session.tenantId;
        if (
          !["GET", "HEAD"].includes(method) &&
          !secretMatches(request.headers["x-csrf-token"], session.csrfToken)
        )
          fail(
            403,
            "Die Sitzung muss neu geladen werden. CSRF-Prüfung fehlgeschlagen.",
          );
        if (path === "/api/auth/logout" && method === "POST") {
          db.prepare("DELETE FROM sessions WHERE token_hash=?").run(
            session.tokenHash,
          );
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
          return send(200, getState(db, tenantId));
        if (path === "/api/profile" && method === "PATCH") {
          const input = await jsonBody(request);
          return send(
            200,
            transaction(db, () =>
              updateProfile(db, tenantId, input.version, input.patch, "web"),
            ),
          );
        }
        if (path === "/api/profile/extract" && method === "POST") {
          const input = await jsonBody(request);
          if (input.mode === "ai") {
            limit(`ai-extract:${tenantId}`, 20, 3600000);
            return send(200, await extractWithAI(db, config, tenantId, input));
          }
          if (input.mode && input.mode !== "rule_based")
            fail(400, "Unbekannter Auswertungsmodus.");
          return send(
            200,
            transaction(db, () =>
              extractProfile(db, tenantId, input.text, "web"),
            ),
          );
        }
        if (path === "/api/profile/approve" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            transaction(db, () => approveProfile(db, tenantId, input.version)),
          );
        }
        if (path === "/api/availability" && method === "GET")
          return send(
            200,
            availability(db, tenantId, url.searchParams.get("date")),
          );
        if (path === "/api/callbacks" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            201,
            idempotent(
              db,
              tenantId,
              "callback",
              input.idempotencyKey,
              input,
              () => createCallback(db, tenantId, input),
            ),
          );
        }
        const callbackPath = path.match(/^\/api\/callbacks\/([\da-f-]{36})$/);
        if (callbackPath && method === "PATCH") {
          const input = await jsonBody(request);
          return send(
            200,
            transaction(db, () =>
              changeCallback(db, tenantId, callbackPath[1], input.status),
            ),
          );
        }
        if (path === "/api/blocks" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            201,
            transaction(db, () => createBlock(db, tenantId, input)),
          );
        }
        const blockPath = path.match(/^\/api\/blocks\/([\da-f-]{36})$/);
        if (blockPath && method === "DELETE") {
          const result = db
            .prepare("DELETE FROM blocks WHERE tenant_id=? AND id=?")
            .run(tenantId, blockPath[1]);
          if (!result.changes) fail(404, "Sperrzeit nicht gefunden.");
          return send(200, { ok: true });
        }
        if (path === "/api/demo/reception" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            idempotent(
              db,
              tenantId,
              "reception",
              input.idempotencyKey,
              input,
              () => reception(db, tenantId, input),
            ),
          );
        }
        if (path === "/api/demo/whatsapp" && method === "POST") {
          const input = await jsonBody(request);
          return send(
            200,
            idempotent(
              db,
              tenantId,
              "owner-command",
              input.idempotencyKey,
              input,
              () => ownerCommand(db, tenantId, input.text),
            ),
          );
        }
        if (path === "/api/whatsapp/link" && method === "POST")
          return send(
            200,
            transaction(db, () => newLink(db, tenantId)),
          );
        if (path === "/api/onboarding-call" && method === "POST") {
          const input = await jsonBody(request);
          if (input.consent !== true)
            fail(
              422,
              "Ein Einrichtungsanruf benötigt Ihre ausdrückliche Zustimmung.",
            );
          const result = idempotent(
            db,
            tenantId,
            "onboarding-call",
            input.idempotencyKey,
            input,
            () => {
              const id = randomUUID(),
                consentAt = new Date().toISOString();
              const detail =
                "Zustimmung gespeichert. Kein Anruf gestartet. Die Telefonverbindung und die ausdrückliche Freigabe des echten Anrufs stehen noch aus.";
              db.prepare("INSERT INTO onboarding_calls VALUES(?,?,?,?,?)").run(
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
          const profile = getProfile(db, tenantId).approved;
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
          limit(`transcribe:${tenantId}`, 10, 3600000);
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
      const relative = extname(requested) ? requested : "/index.html";
      const file = resolve(publicRoot, `.${relative}`);
      if (!file.startsWith(`${publicRoot}${sep}`) || !mime[extname(file)])
        fail(404, "Datei nicht gefunden.");
      let content;
      try {
        content = await readFile(file);
      } catch {
        fail(404, "Datei nicht gefunden.");
      }
      response.writeHead(200, {
        "Content-Type": mime[extname(file)],
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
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
  });
  return {
    db,
    server,
    async listen(port = config.port) {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", resolve);
      });
      baseOrigin = `http://127.0.0.1:${server.address().port}`;
      return baseOrigin;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}
