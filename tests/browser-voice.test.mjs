import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/server.mjs";
import { handleVapi } from "../src/webhooks.mjs";
import { startBrowserCall } from "../src/voice.mjs";

const profile = {
  name: "Nord Browserbetrieb",
  services: "Wartung von Wärmepumpen",
  serviceArea: "Potsdam",
  openingHours: "Montag bis Freitag 08:00 bis 17:00",
  phone: "+493055501010",
  email: "nord@example.invalid",
  faqs: "Der Wartungscode lautet Kranich 47. Die Wartung kostet 179 Euro.",
  appointmentRules: "Rückruf zuerst, Arbeitstermin erst nach Klärung.",
  escalationRules: "Bei Gefahr örtlichen Notruf wählen.",
  unknownAnswer: "Dazu liegen keine freigegebenen Informationen vor.",
  timezone: "Europe/Berlin",
  calendarHours: { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" },
};

async function setup(t, overrides = {}, voiceFetch = async () => {
  throw new Error("Unexpected provider request");
}) {
  const config = {
    databasePath: ":memory:", port: 0, production: false,
    credentials: { VAPI_API_KEY: "private-vapi-fixture", ELEVENLABS_VOICE_ID: "fixture-voice" },
    webhookSecret: "fixture-webhook-secret", publicOrigin: "https://voice.example.invalid",
    voiceEnabled: true, enforceLifecycle: true, maxCallDurationSeconds: 180,
    ...overrides,
  };
  const app = (await createApp(config, { voiceFetch }));
  const origin = await app.listen(0);
  t.after(() => app.close());
  const request = async (path, method = "GET", body, headers = {}) => {
    const response = await fetch(origin + path, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), headers: response.headers };
  };
  const owner = async (digit = 1, approved = true) => {
    const result = await request("/api/auth/register", "POST", {
      businessName: `Browserbetrieb ${digit}`, phone: `+491511000000${digit}`,
      email: `owner${digit}@example.invalid`, password: "fixture-browser-password",
    });
    assert.equal(result.status, 201);
    const cookie = result.headers.get("set-cookie").split(";")[0];
    const headers = { Cookie: cookie, "X-CSRF-Token": result.data.csrfToken };
    const tenantId = result.data.user.id;
    const ownRequest = (path, method, body, extraHeaders) => request(path, method, body, { ...headers, ...extraHeaders });
    if (approved) {
      const changed = await ownRequest("/api/profile", "PATCH", { version: 1, patch: { ...profile, name: `Browserbetrieb ${digit}` } });
      assert.equal(changed.status, 200);
      assert.equal((await ownRequest("/api/profile/approve", "POST", { version: changed.data.version })).status, 200);
    }
    return { tenantId, request: ownRequest, headers };
  };
  return { app, config, origin, request, owner };
}

function providerResponse(id = randomUUID()) {
  return Response.json({ id, type: "vapi.websocketCall", transport: { websocketCallUrl: `wss://api.vapi.ai/${id}/transport` } });
}

async function tools(app, config, providerId, name = "wissen_durchsuchen", args = { frage: "Wartungscode?" }) {
  return (await handleVapi(app.db, config, { message: { type: "tool-calls", call: { id: providerId }, toolCallList: [{ id: randomUUID(), function: { name, arguments: JSON.stringify(args) } }] } }));
}

test("browser call sends the real inbound assistant and preserves the approved knowledge snapshot", async (t) => {
  let body;
  const providerId = randomUUID();
  const { app, config, owner } = await setup(t, {}, async (url, init) => {
    assert.equal(url, "https://api.vapi.ai/call");
    assert.equal(init.headers.Authorization, "Bearer private-vapi-fixture");
    assert.equal(init.redirect, "error");
    body = JSON.parse(init.body);
    return providerResponse(providerId);
  });
  const north = await owner();
  (await app.db.prepare("UPDATE business_access SET status='active' WHERE tenant_id=?").run(north.tenantId));
  (await app.db.prepare("INSERT INTO number_assignments VALUES(?,?,?)").run("inbound-north", "+493055509999", north.tenantId));
  const inbound = (await handleVapi(app.db, config, { message: { type: "assistant-request", call: { id: randomUUID(), phoneNumberId: "inbound-north" } } }));
  const started = await north.request("/api/demo/voice", "POST", { phoneNumberId: "must-be-ignored", assistantId: "must-be-ignored", tenantId: "must-be-ignored" });
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.deepEqual(body.assistant, inbound.assistant);
  assert.deepEqual(Object.keys(body).sort(), ["assistant", "transport"]);
  assert.deepEqual(body.transport, { provider: "vapi.websocket", audioFormat: { format: "pcm_s16le", container: "raw", sampleRate: 16000 } });
  assert.deepEqual(Object.keys(started.data).sort(), ["id", "maxDurationSeconds", "sampleRate", "websocketUrl"]);
  assert.equal(started.data.maxDurationSeconds, 180);
  assert.ok(!JSON.stringify(started.data).includes("private-vapi-fixture"));
  assert.ok(!JSON.stringify(started.data).includes("fixture-webhook-secret"));
  const initialKnowledge = JSON.parse((await tools(app, config, providerId)).results[0].result).profile;
  assert.equal(initialKnowledge.faqs, profile.faqs);
  const changed = await north.request("/api/profile", "PATCH", { version: 2, patch: { faqs: "Entwurf: ein anderer Wartungscode" } });
  assert.equal(changed.status, 200);
  assert.equal((await north.request("/api/profile/approve", "POST", { version: changed.data.version })).status, 200);
  assert.deepEqual(JSON.parse((await tools(app, config, providerId)).results[0].result).profile, initialKnowledge);
  assert.equal((await app.db.prepare("SELECT profile_snapshot FROM call_metrics WHERE call_id=?").get(started.data.id)).profile_snapshot, JSON.stringify(initialKnowledge));
});

test("browser demo accepts Vapi regional websocket transports", async (t) => {
  const providerId = randomUUID();
  const websocketUrl = `wss://phone-call-websocket.aws-us-west-2-backend-production3.vapi.ai/${providerId}/transport`;
  const { owner } = await setup(t, {}, async () => Response.json({
    id: providerId,
    type: "vapi.websocketCall",
    transport: { websocketCallUrl: websocketUrl },
  }));
  const north = await owner();
  const started = await north.request("/api/demo/voice", "POST", {});
  assert.equal(started.status, 201, JSON.stringify(started.data));
  assert.equal(started.data.websocketUrl, websocketUrl);
});

test("dashboard CSP permits Vapi regional websocket transports", async (t) => {
  const { origin } = await setup(t);
  const dashboard = await fetch(`${origin}/login`);
  const connectSources = dashboard.headers.get("content-security-policy")
    .split(";").find((directive) => directive.trim().startsWith("connect-src ")).trim().split(/\s+/).slice(1);
  assert.ok(connectSources.includes("wss://*.vapi.ai"), "dashboard CSP must permit Vapi regional websocket hosts");
  assert.ok(!connectSources.includes("wss:"), "dashboard CSP must not permit arbitrary websocket hosts");
});

test("browser demo rejects untrusted websocket hosts, credentials, ports and protocols", async (t) => {
  for (const websocketUrl of [
    "wss://phone-call-websocket.aws-us-west-2-backend-production3.vapi.ai.evil.invalid/call/transport",
    "wss://phone-call-websocket.aws-us-west-2-backend-production3.evilvapi.ai/call/transport",
    "wss://unrelated.vapi.ai/call/transport",
    "wss://user:password@phone-call-websocket.aws-us-west-2-backend-production3.vapi.ai/call/transport",
    "wss://phone-call-websocket.aws-us-west-2-backend-production3.vapi.ai:8443/call/transport",
    "ws://phone-call-websocket.aws-us-west-2-backend-production3.vapi.ai/call/transport",
    "https://phone-call-websocket.aws-us-west-2-backend-production3.vapi.ai/call/transport",
  ]) {
    const { app, owner } = await setup(t, {}, async () => Response.json({
      id: randomUUID(),
      type: "vapi.websocketCall",
      transport: { websocketCallUrl: websocketUrl },
    }));
    const north = await owner();
    const result = await north.request("/api/demo/voice", "POST", {});
    assert.equal(result.status, 502, websocketUrl);
    assert.equal((await app.db.prepare("SELECT COUNT(*) AS count FROM calls WHERE status IN ('connecting','in_progress')").get()).count, 0);
  }
});

test("browser demo works before phone activation and never queues messages on its final report", async (t) => {
  const providerId = randomUUID();
  const { app, config, owner } = await setup(t, { voiceEnabled: false }, async () => providerResponse(providerId));
  const north = await owner();
  const started = await north.request("/api/demo/voice", "POST", {});
  assert.equal(started.status, 201);
  assert.equal(JSON.parse((await tools(app, config, providerId)).results[0].result).profile.name, "Browserbetrieb 1");
  const date = new Date(Date.now() + 7 * 86400000);
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
  const slots = JSON.parse((await tools(app, config, providerId, "verfuegbarkeit_pruefen", { date: date.toISOString().slice(0, 10) })).results[0].result);
  assert.ok(slots.slots.length > 0);
  const requested = JSON.parse((await tools(app, config, providerId, "rueckruf_anfragen", {
    callerName: "Browsergast", callerPhone: "+4915110000099", reason: "Wärmepumpenwartung",
    start: slots.slots[0].start, end: slots.slots[0].end,
  })).results[0].result);
  assert.equal(requested.callback.status, "requested");
  assert.equal(requested.callback.source, "browser_demo");
  assert.equal((await app.db.prepare("SELECT tenant_id FROM callbacks WHERE id=?").get(requested.callback.id)).tenant_id, north.tenantId);
  assert.equal((await north.request("/api/demo/voice/end", "POST", { id: started.data.id })).status, 200);
  await assert.rejects(async () => (await tools(app, config, providerId)), /nicht mehr aktiv/);
  const report = { message: { type: "end-of-call-report", call: { id: providerId }, analysis: { summary: "Browser demo ended" }, durationSeconds: 15 } };
  assert.deepEqual((await handleVapi(app.db, config, report)), { accepted: true });
  assert.deepEqual((await handleVapi(app.db, config, report)), { accepted: true, duplicate: true });
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS count FROM outbox").get()).count, 0);
  assert.equal((await app.db.prepare("SELECT status FROM calls WHERE id=?").get(started.data.id)).status, "completed");
});

test("browser start and end enforce session tenant, operator role, CSRF, approved profile and suspension", async (t) => {
  const { app, config, owner, request } = await setup(t, {}, async () => providerResponse());
  const north = await owner();
  const south = await owner(2, false);
  assert.equal((await request("/api/demo/voice", "POST", {})).status, 401);
  assert.equal((await north.request("/api/demo/voice", "POST", {}, { "X-CSRF-Token": "wrong" })).status, 403);
  assert.equal((await south.request("/api/demo/voice", "POST", {})).status, 409);
  const started = await north.request("/api/demo/voice", "POST", {});
  assert.equal(started.status, 201);
  assert.equal((await south.request("/api/demo/voice/end", "POST", { id: started.data.id })).status, 404);
  assert.equal((await south.request(`/api/operator/businesses/${north.tenantId}/demo/voice`, "POST", {})).status, 403);
  const providerId = (await app.db.prepare("SELECT provider_id FROM calls WHERE id=?").get(started.data.id)).provider_id;
  (await app.db.prepare("UPDATE business_access SET status='suspended' WHERE tenant_id=?").run(north.tenantId));
  assert.equal((await north.request("/api/demo/voice", "POST", {})).status, 403);
  await assert.rejects(async () => (await tools(app, config, providerId)), /angehalten/);
  assert.equal((await north.request("/api/demo/voice/end", "POST", { id: started.data.id })).status, 200);
});

test("browser setup failures and invalid provider transports fail without exposing provider details", async (t) => {
  for (const [overrides, voiceFetch, expectedStatus] of [
    [{ credentials: {} }, async () => assert.fail("must not call provider"), 503],
    [{ publicOrigin: "http://localhost:8791" }, async () => assert.fail("must not call provider"), 503],
    [{}, async () => Response.json({ error: "private-vapi-fixture" }, { status: 401 }), 502],
    [{}, async () => Response.json({ id: randomUUID(), type: "outboundPhoneCall", transport: { websocketCallUrl: "wss://evil.invalid/transport" } }), 502],
  ]) {
    const local = await setup(t, overrides, voiceFetch);
    const north = await local.owner();
    const result = await north.request("/api/demo/voice", "POST", {});
    assert.equal(result.status, expectedStatus);
    assert.ok(!JSON.stringify(result.data).includes("private-vapi-fixture"));
    assert.equal((await local.app.db.prepare("SELECT COUNT(*) AS count FROM calls WHERE status IN ('connecting','in_progress')").get()).count, 0);
  }
});

test("connecting browser calls reserve capacity before provider I/O", async (t) => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const { app, config, owner } = await setup(t, { maxConcurrentCallsPerBusiness: 1 });
  const north = await owner();
  const first = startBrowserCall(app.db, config, north.tenantId, { fetchImpl: async () => { await pending; return providerResponse(); } });
  await assert.rejects(startBrowserCall(app.db, config, north.tenantId, { fetchImpl: async () => assert.fail("capacity must stop provider call") }), /ausgelastet/);
  release();
  const result = await first;
  assert.equal((await app.db.prepare("SELECT status FROM calls WHERE id=?").get(result.id)).status, "in_progress");
});

test("browser setup diagnostics identify the failed stage without retaining provider details", async (t) => {
  for (const [voiceFetch, expectedDetail] of [
    [async () => Response.json({ error: "private-vapi-fixture fixture-webhook-secret" }, { status: 400 }), { stage: "provider_response", httpStatus: 400 }],
    [async () => new Response("private-vapi-fixture fixture-webhook-secret", { status: 400 }), { stage: "provider_response", httpStatus: 400 }],
    [async () => { throw new Error("private-vapi-fixture fixture-webhook-secret"); }, { stage: "provider_request", httpStatus: null }],
    [async () => Response.json({ id: randomUUID(), type: "vapi.websocketCall", transport: { websocketCallUrl: "wss://private-vapi-fixture.evil.invalid/fixture-webhook-secret" } }), { stage: "transport_validation", httpStatus: 200 }],
  ]) {
    const { app, owner } = await setup(t, {}, voiceFetch);
    const north = await owner();
    const result = await north.request("/api/demo/voice", "POST", {});
    assert.equal(result.status, 502);
    const event = (await app.db.prepare("SELECT kind,status,detail FROM operation_events WHERE kind='browser_voice'").get());
    assert.ok(event, "failed browser setup must leave an operator diagnostic");
    assert.equal(event.status, "failed");
    assert.deepEqual(JSON.parse(event.detail), expectedDetail);
    assert.ok(!JSON.stringify(event).includes("private-vapi-fixture"));
    assert.ok(!JSON.stringify(event).includes("fixture-webhook-secret"));
    assert.equal((await app.db.prepare("SELECT COUNT(*) AS count FROM calls WHERE status IN ('connecting','in_progress')").get()).count, 0);
  }
});

test("browser demo explains exhausted provider credit without exposing the wallet balance", async (t) => {
  const { app, owner } = await setup(t, {}, async () => Response.json({
    message: "Your Wallet Balance is -0.69. Please Purchase More Credits or Upgrade Your Plan Before Proceeding.",
    error: "Bad Request",
    statusCode: 400,
  }, { status: 400 }));
  const north = await owner();
  const result = await north.request("/api/demo/voice", "POST", {});
  assert.equal(result.status, 503);
  assert.equal(result.data.error, "Der Demo-Anruf ist derzeit nicht verfügbar, weil das Guthaben des Sprachdienstes aufgebraucht ist. Bitte kontaktieren Sie Ihren Betreiber.");
  const event = (await app.db.prepare("SELECT detail FROM operation_events WHERE kind='browser_voice'").get());
  assert.deepEqual(JSON.parse(event.detail), { stage: "provider_balance", httpStatus: 400 });
  assert.ok(!JSON.stringify({ event, result }).includes("-0.69"));
  assert.equal((await app.db.prepare("SELECT COUNT(*) AS count FROM calls WHERE status IN ('connecting','in_progress')").get()).count, 0);
});
