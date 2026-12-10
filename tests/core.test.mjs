import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.mjs";
import { zonedInstant } from "../src/domain.mjs";
import { processDeliveries } from "../src/delivery.mjs";

const profile = {
  name: "Meisterbetrieb Nord",
  services: "Sanitärreparaturen und Heizungswartung",
  serviceArea: "Berlin und Potsdam",
  openingHours: "Montag bis Freitag 08:00-17:00",
  phone: "+493055501010",
  email: "buero@example.test",
  faqs: "Anfahrt: Nach Absprache. Preise: Der Betrieb erstellt ein Angebot.",
  appointmentRules: "Rückruf zuerst, Arbeitstermin erst nach Klärung.",
  escalationRules:
    "Bei akuter Gefahr den örtlichen Notruf wählen. Keine Notfallzusage.",
  unknownAnswer:
    "Dazu habe ich keine verlässliche Information. Ich nehme das Anliegen für den Betrieb auf.",
  timezone: "Europe/Berlin",
  calendarHours: { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" },
};
const nextMonday = () => {
  const date = new Date(Date.now() + 7 * 86400000);
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};
const twilioSignature = (url, params) =>
  createHmac("sha1", "test-twilio-token")
    .update(
      Object.keys(params)
        .sort()
        .reduce((s, key) => s + key + params[key], url),
    )
    .digest("base64");

async function setup(t, overrides = {}) {
  const config = {
    databasePath: ":memory:",
    port: 0,
    credentials: {
      TWILIO_ACCOUNT_SID: "ACfixture",
      TWILIO_AUTH_TOKEN: "test-twilio-token",
    },
    webhookSecret: "test-new-service-secret",
    whatsappEnabled: true,
    whatsappSenderNumber: "+15005550006",
    publicOrigin: "https://new-service.example.test",
    production: false,
    ...overrides,
  };
  const app = createApp(config),
    origin = await app.listen(0);
  t.after(() => app.close());
  const unauth = async (path, method = "GET", body, headers = {}) => {
    const response = await fetch(origin + path, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { status: response.status, data, headers: response.headers };
  };
  const owner = async (
    number = "+4915111111111",
    name = "Meisterbetrieb Nord",
  ) => {
    app.db.prepare("INSERT INTO website_allowlist VALUES(?,?) ON CONFLICT(email) DO NOTHING").run(`owner-${number.replace(/\D/g, "")}@example.invalid`, new Date().toISOString());
    const registered = await unauth("/api/auth/register", "POST", {
      businessName: name,
      email: `owner-${number.replace(/\D/g, "")}@example.invalid`,
      phone: number,
      password: "a-strong-local-password",
    });
    assert.equal(registered.status, 201, JSON.stringify(registered.data));
    const cookie = registered.headers.get("set-cookie").split(";")[0],
      csrf = registered.data.csrfToken;
    const request = (path, method = "GET", body, headers = {}) =>
      unauth(path, method, body, {
        Cookie: cookie,
        "X-CSRF-Token": csrf,
        ...headers,
      });
    const approve = async (patch = {}) => {
      const state = await request("/api/state");
      const changed = await request("/api/profile", "PATCH", {
        version: state.data.profile.version,
        patch: { ...profile, ...patch },
      });
      assert.equal(changed.status, 200, JSON.stringify(changed.data));
      const approved = await request("/api/profile/approve", "POST", {
        version: changed.data.version,
      });
      assert.equal(approved.status, 200, JSON.stringify(approved.data));
      return approved.data;
    };
    return {
      request,
      approve,
      cookie,
      csrf,
      id: registered.data.user.id,
      number,
    };
  };
  const whatsapp = async (params, signature = true) => {
    params = {
      AccountSid: config.credentials.TWILIO_ACCOUNT_SID,
      To: `whatsapp:${config.whatsappSenderNumber}`,
      ...params,
    };
    const response = await fetch(origin + "/webhooks/whatsapp", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": signature
          ? twilioSignature(config.publicOrigin + "/webhooks/whatsapp", params)
          : "invalid",
      },
      body: new URLSearchParams(params),
    });
    return { status: response.status, text: await response.text() };
  };
  const vapi = (body) =>
    unauth(
      "/webhooks/vapi",
      "POST",
      { message: body },
      { "X-Vapi-Secret": config.webhookSecret },
    );
  return { app, origin, unauth, owner, whatsapp, vapi };
}
const callbackInput = (slot) => ({
  ...slot,
  callerName: "Frau Weber",
  callerPhone: "+4915222222222",
  reason: "Wasserhahn tropft",
  idempotencyKey: randomUUID(),
});

test("outgoing delivery callbacks bind the SaaS sender, accept failures and resist delayed state regression", async (t) => {
  const { app, origin, owner } = await setup(t);
  const a = await owner();
  const id = randomUUID();
  app.db
    .prepare("INSERT INTO outbox VALUES(?,?,?,?,?,?,?)")
    .run(
      id,
      a.id,
      "whatsapp_reply",
      JSON.stringify({ providerMessageId: "SM-delivery-fixture" }),
      "queued",
      "",
      new Date().toISOString(),
    );
  app.db.prepare("UPDATE businesses SET phone_verified=1 WHERE id=?").run(a.id);
  app.db
    .prepare("INSERT INTO whatsapp_links VALUES(?,?,?)")
    .run(`whatsapp:${a.number}`, a.id, new Date().toISOString());
  app.db
    .prepare(
      "INSERT INTO delivery_attempts(outbox_id,provider_message_id,updated_at) VALUES(?,?,?)",
    )
    .run(id, "SM-delivery-fixture", Date.now());
  const status = async (value, from = "whatsapp:+15005550006") => {
    const params = {
      AccountSid: "ACfixture",
      From: from,
      To: `whatsapp:${a.number}`,
      MessageSid: "SM-delivery-fixture",
      MessageStatus: value,
      ...(value === "failed" ? { ErrorCode: "63016" } : {}),
    };
    return fetch(origin + "/webhooks/whatsapp/status", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": twilioSignature(
          "https://new-service.example.test/webhooks/whatsapp/status",
          params,
        ),
      },
      body: new URLSearchParams(params),
    });
  };
  assert.equal((await status("failed", "whatsapp:+15005550007")).status, 403);
  assert.equal((await status("failed")).status, 200);
  assert.equal(
    app.db.prepare("SELECT state FROM outbox WHERE id=?").get(id).state,
    "failed",
  );
  assert.match(
    app.db.prepare("SELECT detail FROM outbox WHERE id=?").get(id).detail,
    /63016/,
  );
  assert.equal((await status("delivered")).status, 200);
  assert.equal((await status("sent")).status, 200);
  assert.equal(
    app.db.prepare("SELECT state FROM outbox WHERE id=?").get(id).state,
    "delivered",
  );
});

test("email login requires the account email and its password", async (t) => {
  const { unauth, owner } = await setup(t);
  const a = await owner();
  assert.equal((await unauth("/api/state")).status, 401);
  assert.equal(
    (
      await unauth("/api/auth/login", "POST", {
        email: `owner-${a.number.replace(/\D/g, "")}@example.invalid`,
        password: "incorrect-password",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await unauth("/api/auth/login", "POST", {
        email: `owner-${a.number.replace(/\D/g, "")}@example.invalid`,
        password: "a-strong-local-password",
      })
    ).status,
    200,
  );
  assert.equal(
    (await a.request("/api/session")).data.user.phoneVerified,
    false,
  );
  assert.match(a.cookie, /^empfang_session=[a-f0-9]{64}$/);
});

test("profile approval is versioned, incomplete profiles cannot activate, stale writes fail", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  assert.equal(
    (await a.request("/api/profile/approve", "POST", { version: 1 })).status,
    422,
  );
  const approved = await a.approve();
  const changed = await a.request("/api/profile", "PATCH", {
    version: approved.version,
    patch: { services: "Neue Leistung" },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.approved.services, profile.services);
  assert.equal(
    (
      await a.request("/api/profile", "PATCH", {
        version: approved.version,
        patch: { services: "Verlorene Änderung" },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await a.request("/api/profile/approve", "POST", {
        version: approved.version,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await a.request("/api/profile/approve", "POST", {
        version: changed.data.version,
      })
    ).status,
    200,
  );
});

test("extraction reports unsupported prose and contradictory facts without inventing fields", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  const unparsed = await a.request("/api/profile/extract", "POST", {
    text: "Wir reparieren gern Dinge in Berlin.",
  });
  assert.equal(unparsed.data.mode, "rule_based");
  assert.equal(unparsed.data.draft.services, "");
  assert.equal(unparsed.data.unparsed.length, 1);
  assert.equal(
    (
      await a.request("/api/profile/extract", "POST", {
        text: "Leistungen: A\nLeistungen: B",
      })
    ).status,
    422,
  );
  const state = (await a.request("/api/state")).data;
  assert.equal(state.profile.version, 1);
  const extracted = await a.request("/api/profile/extract", "POST", {
    text: "Leistungen: Reparaturen\nGebiet: Berlin",
  });
  assert.equal(extracted.data.draft.services, "Reparaturen");
  assert.equal(extracted.data.draft.serviceArea, "Berlin");
  const hours = await a.request("/api/profile", "PATCH", {
    version: extracted.data.version,
    patch: { openingHours: "08:00-18:00" },
  });
  assert.equal(hours.data.draft.openingHours, "08:00-18:00");
  assert(!hours.data.gaps.some((gap) => gap.includes("widersprechen")));
});

test("two business accounts isolate profiles, calls, summaries, calendars, and identifiers", async (t) => {
  const { owner } = await setup(t),
    a = await owner(),
    b = await owner("+4915111111112", "Betrieb Süd");
  await a.approve();
  await b.approve({ name: "Betrieb Süd", services: "Malerarbeiten" });
  const slots = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots;
  const result = await a.request("/api/demo/reception", "POST", {
    ...callbackInput(slots[0]),
    question: "Welche Leistungen bieten Sie an?",
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.match(result.data.answer, /Sanitär/);
  const stateB = (await b.request(`/api/state?tenantId=${a.id}`)).data;
  assert.equal(stateB.calls.length, 0);
  assert.equal(stateB.callbacks.length, 0);
  assert.equal(stateB.profile.approved.name, "Betrieb Süd");
  assert.equal(
    (
      await b.request(`/api/callbacks/${result.data.callback.id}`, "PATCH", {
        status: "confirmed",
        tenantId: a.id,
      })
    ).status,
    404,
  );
  const bSlots = (await b.request(`/api/availability?date=${nextMonday()}`))
    .data.slots;
  assert(bSlots.some((slot) => slot.start === slots[0].start));
  const answerB = await b.request("/api/demo/reception", "POST", {
    callerName: "B",
    callerPhone: "+4915333333333",
    question: "Leistungen?",
    idempotencyKey: randomUUID(),
  });
  assert.match(answerB.data.answer, /Malerarbeiten/);
  assert.doesNotMatch(answerB.data.answer, /Sanitär/);
});

test("simultaneous requests cannot double book and duplicate requests converge", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  await a.approve();
  const slot = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots[0];
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      a.request("/api/callbacks", "POST", callbackInput(slot)),
    ),
  );
  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(results.filter((result) => result.status === 409).length, 9);
  const later = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots[0];
  const input = callbackInput(later);
  const first = await a.request("/api/callbacks", "POST", input),
    second = await a.request("/api/callbacks", "POST", input);
  assert.equal(first.data.id, second.data.id);
  assert.equal(
    (
      await a.request("/api/callbacks", "POST", {
        ...input,
        reason: "different",
      })
    ).status,
    409,
  );
  assert.equal((await a.request("/api/state")).data.callbacks.length, 2);
});

test("available, provisional and confirmed callback states remain distinct, cancellation frees the slot", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  await a.approve();
  const slots = (await a.request(`/api/availability?date=${nextMonday()}`))
    .data;
  assert.equal(slots.source, "internal");
  const result = await a.request("/api/demo/reception", "POST", {
    ...callbackInput(slots.slots[0]),
    question: "Kann ich einen Arbeitstermin buchen?",
  });
  assert.match(result.data.answer, /vorläufig/);
  assert.match(result.data.answer, /nicht vereinbart/);
  assert.equal(result.data.callback.status, "requested");
  const confirmed = await a.request(
    `/api/callbacks/${result.data.callback.id}`,
    "PATCH",
    { status: "confirmed" },
  );
  assert.match(confirmed.data.notice, /Kein Arbeits/);
  assert.equal(
    (await a.request("/api/state")).data.callbacks[0].status,
    "confirmed",
  );
  assert.equal(
    (
      await a.request("/api/blocks", "POST", {
        ...slots.slots[0],
        reason: "Pause",
      })
    ).status,
    409,
  );
  await a.request(`/api/callbacks/${result.data.callback.id}`, "PATCH", {
    status: "cancelled",
  });
  const free = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots;
  assert(free.some((slot) => slot.start === slots.slots[0].start));
  const block = await a.request("/api/blocks", "POST", {
    ...slots.slots[0],
    reason: "Pause",
  });
  assert.equal(block.status, 201);
  assert(
    !(
      await a.request(`/api/availability?date=${nextMonday()}`)
    ).data.slots.some((slot) => slot.start === slots.slots[0].start),
  );
  assert.equal(
    (await a.request(`/api/blocks/${block.data.id}`, "DELETE")).status,
    200,
  );
});

test("calendar honors business hours, time zones, weekends and missing DST instants", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  await a.approve();
  assert.equal(
    zonedInstant("2027-01-04", "08:00", "Europe/Berlin"),
    Date.parse("2027-01-04T07:00:00Z"),
  );
  assert.equal(
    zonedInstant("2027-07-05", "08:00", "Europe/Berlin"),
    Date.parse("2027-07-05T06:00:00Z"),
  );
  assert.equal(zonedInstant("2027-03-28", "02:30", "Europe/Berlin"), null);
  assert.equal(
    (await a.request("/api/availability?date=2027-01-03")).data.slots.length,
    0,
  );
  assert.equal(
    (await a.request("/api/availability?date=2027-99-99")).status,
    400,
  );
  assert.equal(
    (
      await a.request(
        "/api/callbacks",
        "POST",
        callbackInput({
          start: "2027-01-04T02:00:00Z",
          end: "2027-01-04T02:30:00Z",
        }),
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await a.request(
        "/api/callbacks",
        "POST",
        callbackInput({
          start: "2027-01-04T08:00:00",
          end: "2027-01-04T08:30:00",
        }),
      )
    ).status,
    400,
  );
});

test("onboarding call consent is explicit, durable and never starts a real call", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  assert.equal(
    (
      await a.request("/api/onboarding-call", "POST", {
        consent: false,
        idempotencyKey: randomUUID(),
      })
    ).status,
    422,
  );
  const input = { consent: true, idempotencyKey: randomUUID() };
  const first = await a.request("/api/onboarding-call", "POST", input),
    second = await a.request("/api/onboarding-call", "POST", input);
  assert.equal(first.status, 201);
  assert.equal(first.data.id, second.data.id);
  assert.equal(first.data.status, "awaiting_connection_and_authorization");
  assert.equal((await a.request("/api/state")).data.onboardingCalls.length, 1);
});

test("WhatsApp voice uploads require separately recorded consent and never implicitly activate a profile", async (t) => {
  const { owner, whatsapp, app } = await setup(t),
    a = await owner();
  await a.approve();
  const code = (await a.request("/api/whatsapp/link", "POST", {})).data.code;
  await whatsapp({
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-link-audio",
    Body: `Verbinden ${code}`,
  });
  const audio = {
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-audio-no-consent",
    Body: "",
    NumMedia: "1",
    MediaContentType0: "audio/ogg",
    MediaUrl0: "https://attacker.test/private",
  };
  assert.equal((await whatsapp(audio)).status, 200);
  assert.equal(
    (await a.request("/api/state")).data.profile.approved.services,
    profile.services,
  );
  assert.equal(
    app.db
      .prepare("SELECT allowed FROM voice_consents WHERE tenant_id=?")
      .get(a.id),
    undefined,
  );
  await whatsapp({
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-audio-consent",
    Body: "Sprachnachrichten erlauben",
  });
  assert.equal((await a.request("/api/state")).data.voiceConsent, true);
  assert.equal(
    (await whatsapp({ ...audio, MessageSid: "SM-audio-bad-url" })).status,
    200,
  );
  const pending = app.db
    .prepare(
      "SELECT payload FROM outbox WHERE tenant_id=? AND kind='whatsapp_reply' ORDER BY rowid DESC LIMIT 1",
    )
    .get(a.id);
  assert.match(JSON.parse(pending.payload).text, /gehört nicht/);
  await whatsapp({
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-audio-revoke",
    Body: "Sprachnachrichten widerrufen",
  });
  assert.equal((await a.request("/api/state")).data.voiceConsent, false);
});

test("sessions, profiles and callback requests persist across a real database restart", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "handwerk-test-"));
  const apps = [];
  t.after(async () => {
    for (const app of apps) await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  const config = {
    databasePath: join(dir, "app.sqlite"),
    port: 0,
    credentials: {},
    webhookSecret: "test-secret",
    whatsappEnabled: false,
    publicOrigin: "",
    production: false,
  };
  const first = createApp(config),
    origin = await first.listen(0);
  apps.push(first);
  first.db.prepare("INSERT INTO website_allowlist VALUES(?,?)").run("persistent@example.invalid", new Date().toISOString());
  const registered = await fetch(origin + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      businessName: "Persistent",
      email: "persistent@example.invalid",
      phone: "+4915777777777",
      password: "a-persistent-password",
    }),
  });
  const cookie = registered.headers.get("set-cookie").split(";")[0],
    session = await registered.json();
  let response = await fetch(origin + "/api/profile", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": session.csrfToken,
    },
    body: JSON.stringify({ version: 1, patch: profile }),
  });
  assert.equal(response.status, 200);
  await response.json();
  response = await fetch(origin + "/api/profile/approve", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": session.csrfToken,
    },
    body: JSON.stringify({ version: 2 }),
  });
  assert.equal(response.status, 200);
  await response.json();
  response = await fetch(origin + `/api/availability?date=${nextMonday()}`, {
    headers: { Cookie: cookie },
  });
  const slots = await response.json();
  response = await fetch(origin + "/api/callbacks", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": session.csrfToken,
    },
    body: JSON.stringify(callbackInput(slots.slots[0])),
  });
  assert.equal(response.status, 201);
  const callback = await response.json();
  await first.close();
  apps.pop();
  const second = createApp(config),
    secondOrigin = await second.listen(0);
  apps.push(second);
  response = await fetch(secondOrigin + "/api/state", {
    headers: { Cookie: cookie },
  });
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.profile.draft.services, profile.services);
  assert.equal(state.profile.version, 2);
  assert.equal(state.callbacks[0].id, callback.id);
  assert.equal(state.callbacks[0].status, "requested");
});

test("CSRF, cross-origin requests, malicious hosts and traversal are denied", async (t) => {
  const { owner, unauth, origin } = await setup(t),
    a = await owner();
  assert.equal(
    (
      await a.request(
        "/api/profile",
        "PATCH",
        { version: 1, patch: { name: "bad" } },
        { "X-CSRF-Token": "" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await a.request(
        "/api/profile",
        "PATCH",
        { version: 1, patch: { name: "bad" } },
        { Origin: "https://attacker.test" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await unauth(
        "/api/auth/register",
        "POST",
        {
          businessName: "Bad",
          phone: "+4915444444444",
          password: "long-password-abc",
        },
        { Origin: "https://attacker.test" },
      )
    ).status,
    403,
  );
  const maliciousHost = await new Promise((resolve, reject) => {
    const request = httpRequest(
      `${origin}/api/session`,
      { headers: { Host: "attacker.test" } },
      (response) => {
        response.resume();
        response.on("end", () => resolve(response.statusCode));
      },
    );
    request.on("error", reject);
    request.end();
  });
  assert.equal(maliciousHost, 403);
  assert.equal((await unauth("/.env")).status, 404);
  assert.equal((await unauth("/%2e%2e%2f.env")).status, 404);
});

test("unsigned and unknown signed WhatsApp senders cannot read or change customer records", async (t) => {
  const { owner, whatsapp } = await setup(t),
    a = await owner();
  await a.approve();
  const params = {
    From: "whatsapp:+4915999999999",
    MessageSid: "SM-untrusted",
    Body: "Profil: Leistungen = Betrug",
  };
  assert.equal((await whatsapp(params, false)).status, 403);
  assert.equal((await whatsapp(params)).status, 403);
  const state = (await a.request("/api/state")).data;
  assert.equal(state.messages.length, 0);
  assert.equal(state.profile.draft.services, profile.services);
});

test("WhatsApp secure linking binds the expected owner, duplicates are idempotent, updates need version approval", async (t) => {
  const { owner, whatsapp } = await setup(t),
    a = await owner();
  await a.approve();
  const code = (await a.request("/api/whatsapp/link", "POST", {})).data.code;
  assert.equal(
    (
      await whatsapp({
        From: "whatsapp:+4915999999999",
        MessageSid: "SM-wrong-owner",
        Body: `Verbinden ${code}`,
      })
    ).status,
    403,
  );
  const linked = {
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-link",
    Body: `Verbinden ${code}`,
  };
  assert.equal((await whatsapp(linked)).status, 200);
  assert.equal((await whatsapp(linked)).status, 200);
  assert.equal((await a.request("/api/session")).data.user.phoneVerified, true);
  const changed = {
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-update",
    Body: "Profil: Leistungen = Neue Reparaturen",
  };
  assert.equal((await whatsapp(changed)).status, 200);
  assert.equal((await whatsapp(changed)).status, 200);
  const state = (await a.request("/api/state")).data;
  assert.equal(state.profile.draft.services, "Neue Reparaturen");
  assert.equal(state.profile.approved.services, profile.services);
  assert.equal(
    state.messages.filter((message) => message.direction === "owner").length,
    1,
  );
  assert(state.outbox.every((item) => item.state === "blocked"));
  assert.equal(
    (
      await whatsapp({
        From: `whatsapp:${a.number}`,
        MessageSid: "SM-stale",
        Body: `Freigeben ${state.profile.version - 1}`,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await whatsapp({
        From: `whatsapp:${a.number}`,
        MessageSid: "SM-approve",
        Body: `Freigeben ${state.profile.version}`,
      })
    ).status,
    200,
  );
  assert.equal(
    (await a.request("/api/state")).data.profile.approved.services,
    "Neue Reparaturen",
  );
});

test("signed SMS, wrong account and wrong destination cannot invoke WhatsApp owner changes", async (t) => {
  const { owner, whatsapp } = await setup(t),
    a = await owner();
  await a.approve();
  const code = (await a.request("/api/whatsapp/link", "POST", {})).data.code;
  const body = {
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-boundary-fixture",
    Body: `Verbinden ${code}`,
  };
  assert.equal((await whatsapp({ ...body, From: a.number })).status, 403);
  assert.equal((await whatsapp({ ...body, To: "+15005550006" })).status, 403);
  assert.equal(
    (await whatsapp({ ...body, To: "whatsapp:+15005550007" })).status,
    403,
  );
  assert.equal(
    (await whatsapp({ ...body, AccountSid: "AC-other-fixture" })).status,
    403,
  );
  assert.equal(
    (await a.request("/api/session")).data.user.phoneVerified,
    false,
  );
  assert.equal((await whatsapp(body)).status, 200);
});

test("WhatsApp webhook stays disabled until its own exact sender has been configured", async (t) => {
  const { whatsapp } = await setup(t, { whatsappSenderNumber: "" });
  assert.equal(
    (
      await whatsapp({
        From: "whatsapp:+4917000001111",
        MessageSid: "SM-unconfigured",
        Body: "Profil",
      })
    ).status,
    503,
  );
});

test("simultaneous duplicate voice webhooks share one provider transcription before committing once", async (t) => {
  const { owner, whatsapp, app } = await setup(t, {
    credentials: {
      TWILIO_ACCOUNT_SID: "ACfixture",
      TWILIO_AUTH_TOKEN: "test-twilio-token",
      ELEVENLABS_API_KEY: "test-audio-key",
    },
  });
  const a = await owner();
  await a.approve();
  const code = (await a.request("/api/whatsapp/link", "POST", {})).data.code;
  await whatsapp({
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-link-concurrent",
    Body: `Verbinden ${code}`,
  });
  await whatsapp({
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-consent-concurrent",
    Body: "Sprachnachrichten erlauben",
  });
  const realFetch = globalThis.fetch;
  let release,
    entered,
    transcriptions = 0,
    downloads = 0;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const requested = new Promise((resolve) => {
    entered = resolve;
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).startsWith("https://api.twilio.com/")) {
      downloads++;
      return new Response(Buffer.alloc(1000), {
        headers: { "Content-Type": "audio/ogg" },
      });
    }
    if (String(url).startsWith("https://api.elevenlabs.io/")) {
      transcriptions++;
      entered();
      await waiting;
      return Response.json({ text: "Leistungen: Neue Heizungswartung" });
    }
    return realFetch(url, options);
  });
  const message = {
    From: `whatsapp:${a.number}`,
    MessageSid: "SM-concurrent-audio",
    Body: "",
    NumMedia: "1",
    MediaContentType0: "audio/ogg",
    MediaUrl0:
      "https://api.twilio.com/2010-04-01/Accounts/ACfixture/Messages/SM-concurrent-audio/Media/ME-fixture",
  };
  const first = whatsapp(message);
  await requested;
  const secondReceived = new Promise((resolve) =>
    app.server.once("request", (request) =>
      request.once("end", () => setImmediate(resolve)),
    ),
  );
  const second = whatsapp(message);
  await secondReceived;
  release();
  const responses = await Promise.all([first, second]);
  assert(responses.every((response) => response.status === 200));
  assert.equal(transcriptions, 1);
  assert.equal(downloads, 1);
  assert.equal(
    (await a.request("/api/state")).data.profile.draft.services,
    "Neue Heizungswartung",
  );
  assert.equal(
    app.db
      .prepare(
        "SELECT count(*) AS total FROM webhook_events WHERE event_id='SM-concurrent-audio'",
      )
      .get().total,
    1,
  );
});

test("WhatsApp callback changes require a separate confirmation bound to the exact request", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  await a.approve();
  const slot = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots[0];
  const callback = (
    await a.request("/api/callbacks", "POST", callbackInput(slot))
  ).data;
  const ask = await a.request("/api/demo/whatsapp", "POST", {
    text: `Bestätigen ${callback.id}`,
    idempotencyKey: randomUUID(),
  });
  assert.equal(
    (await a.request("/api/state")).data.callbacks[0].status,
    "requested",
  );
  const confirmation = ask.data.reply.match(/Ja ([\da-f-]{8})/)[0];
  const confirmed = await a.request("/api/demo/whatsapp", "POST", {
    text: confirmation,
    idempotencyKey: randomUUID(),
  });
  assert.equal(confirmed.status, 200);
  assert.equal(
    (await a.request("/api/state")).data.callbacks[0].status,
    "confirmed",
  );
});

test("reception is atomic when validation fails after provisional reservation", async (t) => {
  const { owner } = await setup(t),
    a = await owner();
  await a.approve();
  const slot = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots[0];
  const response = await a.request("/api/demo/reception", "POST", {
    ...callbackInput(slot),
    question: "",
  });
  assert.equal(response.status, 400);
  const state = (await a.request("/api/state")).data;
  assert.equal(state.calls.length, 0);
  assert.equal(state.callbacks.length, 0);
});

test("real Vapi webhooks require own secret and explicit number assignment; summaries and tools are idempotent", async (t) => {
  const { owner, unauth, vapi, app } = await setup(t),
    a = await owner();
  await a.approve();
  const message = {
    type: "assistant-request",
    call: { id: "real-call-fixture", phoneNumberId: "new-number-fixture" },
  };
  assert.equal(
    (await unauth("/webhooks/vapi", "POST", { message })).status,
    403,
  );
  assert.equal((await vapi(message)).status, 404);
  app.db
    .prepare("INSERT INTO number_assignments VALUES(?,?,?)")
    .run("new-number-fixture", "+49305559999", a.id);
  const start = await vapi(message);
  assert.equal(start.status, 200, JSON.stringify(start.data));
  assert.match(start.data.assistant.firstMessage, /KI/);
  assert.equal(start.data.assistant.artifactPlan.recordingEnabled, false);
  assert.equal(start.data.assistant.backgroundSound, "off");
  assert.equal(
    start.data.assistant.server.url,
    "https://new-service.example.test/webhooks/vapi",
  );
  assert.equal(
    start.data.assistant.server.headers["x-vapi-secret"],
    "test-new-service-secret",
  );
  const slot = (await a.request(`/api/availability?date=${nextMonday()}`)).data
    .slots[0];
  const tool = {
    type: "tool-calls",
    call: message.call,
    toolCallList: [
      {
        id: "tool-fixture",
        function: { name: "rueckruf_anfragen", arguments: callbackInput(slot) },
      },
    ],
  };
  assert.equal((await vapi(tool)).status, 200);
  assert.equal((await vapi(tool)).status, 200);
  assert.equal((await a.request("/api/state")).data.callbacks.length, 1);
  const report = {
    type: "end-of-call-report",
    call: message.call,
    analysis: {
      summary:
        "Anrufer möchte einen Rückruf. Der Wunsch wurde vorläufig aufgenommen.",
      structuredData: {
        anliegen: "Reparatur",
        rueckruf_gewuenscht: true,
        transcript: "should never store",
      },
    },
    artifact: { transcript: "never store" },
  };
  assert.equal((await vapi(report)).status, 200);
  assert.equal((await vapi(report)).data.duplicate, true);
  const state = (await a.request("/api/state")).data;
  assert.equal(state.calls.length, 1);
  assert.equal(
    state.outbox.filter((item) => item.kind === "summary").length,
    1,
  );
  assert.equal(state.calls[0].data.transcript, undefined);
  assert.equal(state.forwarding.status, "not_verified");
  const preview = await a.request("/api/assistant");
  assert(!JSON.stringify(preview.data).includes("test-new-service-secret"));
});

test("simulated messages cannot be invoked without dashboard authentication and no real channel is claimed", async (t) => {
  const { owner, unauth } = await setup(t),
    a = await owner();
  assert.equal(
    (
      await unauth("/api/demo/whatsapp", "POST", {
        text: "Profil",
        idempotencyKey: "anon",
      })
    ).status,
    401,
  );
  const state = (await a.request("/api/state")).data;
  assert.equal(state.integration.whatsapp, "not_connected");
  assert.equal(state.integration.voice, "not_connected");
  assert.equal(state.integration.externalCalendar, "not_connected");
  assert.equal(state.forwarding.receptionistNumber, null);
});

test("WhatsApp recipient setup is tenant-scoped and changing it revokes old access without changing account identity", async (t) => {
  const { app, owner, whatsapp, unauth } = await setup(t);
  const a = await owner();
  const b = await owner("+4915222222222", "South");
  assert.equal((await unauth("/api/whatsapp/recipient", "POST", { phone: "+4915333333333" })).status, 401);
  assert.equal((await a.request("/api/whatsapp/recipient", "POST", { phone: "invalid" })).status, 400);
  assert.equal((await a.request("/api/whatsapp/recipient", "POST", { phone: b.number })).status, 409);
  const code = (await a.request("/api/whatsapp/link", "POST", {})).data.code;
  assert.equal((await whatsapp({ From: `whatsapp:${a.number}`, MessageSid: "SM-original-link", Body: `Verbinden ${code}` })).status, 200);
  assert.equal((await whatsapp({ From: `whatsapp:${a.number}`, MessageSid: "SM-original-optin", Body: "Benachrichtigungen erlauben" })).status, 200);
  const oldCode = (await a.request("/api/whatsapp/link", "POST", {})).data.code;
  app.db.prepare("INSERT INTO voice_consents VALUES(?,1,?)").run(a.id, new Date().toISOString());
  const recipient = "+4915333333333";
  const changed = await a.request("/api/whatsapp/recipient", "POST", { phone: recipient });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.changed, true);
  const state = (await a.request("/api/state")).data;
  assert.equal(state.business.phone, a.number);
  assert.equal(state.business.phoneVerified, true);
  assert.equal(state.whatsapp.recipient, recipient);
  assert.equal(state.whatsapp.linked, false);
  assert.equal(state.whatsapp.optedIn, false);
  assert.equal(state.whatsapp.windowOpen, false);
  assert.equal(state.voiceConsent, false);
  assert.equal(state.whatsapp.senderNumber, "+15005550006");
  assert.equal(state.whatsapp.webhookEnabled, true);
  assert.equal(state.whatsapp.deliveryEnabled, false);
  assert.equal(state.whatsapp.templateConfigured, false);
  assert.ok(state.outbox.every((item) => item.state === "suppressed"));
  assert.equal((await b.request("/api/state")).data.whatsapp.recipient, b.number);
  assert.equal((await b.request("/api/whatsapp/recipient", "POST", { phone: recipient })).status, 409);
  assert.equal((await b.request(`/api/operator/businesses/${a.id}/whatsapp/recipient`, "POST", { phone: "+4915444444444" })).status, 403);
  assert.equal((await whatsapp({ From: `whatsapp:${a.number}`, MessageSid: "SM-old-sender", Body: "Profil" })).status, 403);
  assert.equal((await whatsapp({ From: `whatsapp:${recipient}`, MessageSid: "SM-old-code", Body: `Verbinden ${oldCode}` })).status, 403);
  const link = (await a.request("/api/whatsapp/link", "POST", {})).data;
  assert.equal(link.recipient, recipient);
  assert.equal(link.senderNumber, "+15005550006");
  assert.equal((await whatsapp({ From: `whatsapp:${a.number}`, MessageSid: "SM-wrong-new-code", Body: `Verbinden ${link.code}` })).status, 403);
  assert.equal((await whatsapp({ From: `whatsapp:${recipient}`, MessageSid: "SM-new-code", Body: `Verbinden ${link.code}` })).status, 200);
  assert.equal((await a.request("/api/state")).data.whatsapp.linked, true);
  assert.equal((await a.request("/api/whatsapp/recipient", "POST", { phone: recipient })).data.changed, false);
  assert.equal((await a.request("/api/state")).data.whatsapp.linked, true);
  assert.equal((await a.request("/api/export")).data.whatsappRecipient.phone, recipient);
  app.db.prepare("INSERT INTO website_allowlist VALUES(?,?)").run("collision@example.invalid", new Date().toISOString());
  assert.equal((await unauth("/api/auth/register", "POST", {
    businessName: "Collision", phone: recipient, email: "collision@example.invalid", password: "a-strong-local-password",
  })).status, 409);
});

test("linking a separately configured WhatsApp recipient does not verify the account phone", async (t) => {
  const { owner, whatsapp } = await setup(t);
  const a = await owner();
  const recipient = "+4915333333333";
  await a.request("/api/whatsapp/recipient", "POST", { phone: recipient });
  const { code } = (await a.request("/api/whatsapp/link", "POST", {})).data;
  assert.equal((await whatsapp({ From: `whatsapp:${recipient}`, MessageSid: "SM-separate-recipient", Body: `Verbinden ${code}` })).status, 200);
  const state = (await a.request("/api/state")).data;
  assert.equal(state.whatsapp.linked, true);
  assert.equal(state.business.phoneVerified, false);
});

test("accepted WhatsApp jobs retain their original recipient for signed status callbacks after a number change", async (t) => {
  const accountSid = `AC${"a".repeat(32)}`;
  const { app, origin, owner, whatsapp } = await setup(t, {
    credentials: { TWILIO_ACCOUNT_SID: accountSid, TWILIO_AUTH_TOKEN: "test-twilio-token" },
  });
  const a = await owner();
  const { code } = (await a.request("/api/whatsapp/link", "POST", {})).data;
  assert.equal((await whatsapp({
    From: `whatsapp:${a.number}`, MessageSid: "SM-original-recipient-link", Body: `Verbinden ${code}`,
  })).status, 200);
  const result = await processDeliveries(app.db, {
    deliveryEnabled: true,
    whatsappSenderNumber: "+15005550006",
    publicOrigin: "https://new-service.example.test",
    credentials: { TWILIO_ACCOUNT_SID: accountSid, TWILIO_AUTH_TOKEN: "test-twilio-token" },
  }, {
    fetchImpl: async (_, options) => {
      assert.equal(options.body.get("To"), `whatsapp:${a.number}`);
      return Response.json({ sid: "SMoriginalRecipient", status: "accepted" }, { status: 201 });
    },
  });
  assert.equal(result.accepted, 1);
  const attempt = app.db.prepare("SELECT * FROM delivery_attempts WHERE provider_message_id=?").get("SMoriginalRecipient");
  assert.equal(attempt.recipient_address, `whatsapp:${a.number}`);
  app.db.prepare(`INSERT INTO outbox SELECT 'legacy-accepted',tenant_id,kind,payload,state,detail,created_at
    FROM outbox WHERE id=?`).run(attempt.outbox_id);
  app.db.prepare(`INSERT INTO delivery_attempts(outbox_id,provider_message_id,updated_at)
    VALUES('legacy-accepted','SMlegacyRecipient',?)`).run(Date.now());
  const nextRecipient = "+4915333333333";
  assert.equal((await a.request("/api/whatsapp/recipient", "POST", { phone: nextRecipient })).status, 200);
  const callback = async (recipient, status, messageId = "SMoriginalRecipient") => {
    const params = {
      AccountSid: accountSid, From: "whatsapp:+15005550006", To: `whatsapp:${recipient}`,
      MessageSid: messageId, MessageStatus: status,
    };
    return fetch(origin + "/webhooks/whatsapp/status", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Twilio-Signature": twilioSignature("https://new-service.example.test/webhooks/whatsapp/status", params),
      },
      body: new URLSearchParams(params),
    });
  };
  assert.equal(app.db.prepare("SELECT recipient_address FROM delivery_attempts WHERE outbox_id='legacy-accepted'").get().recipient_address, `whatsapp:${a.number}`);
  assert.equal((await callback(nextRecipient, "delivered", "SMlegacyRecipient")).status, 403);
  assert.equal((await callback(a.number, "delivered", "SMlegacyRecipient")).status, 200);
  assert.equal(app.db.prepare("SELECT state FROM outbox WHERE id='legacy-accepted'").get().state, "delivered");
  assert.equal((await callback(nextRecipient, "delivered")).status, 403);
  assert.equal((await callback(a.number, "delivered")).status, 200);
  assert.equal(app.db.prepare("SELECT state FROM outbox WHERE id=?").get(attempt.outbox_id).state, "delivered");
  assert.equal((await callback(a.number, "read")).status, 200);
  assert.equal(app.db.prepare("SELECT state FROM outbox WHERE id=?").get(attempt.outbox_id).state, "read");
});
