import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/server.mjs";
import { bootstrapOperator } from "../src/control.mjs";
import {
  getProfile,
  updateProfile,
  approveProfile,
  idempotent,
} from "../src/domain.mjs";
import { applyRetention } from "../src/privacy.mjs";
import { reconcileCalls } from "../src/voice.mjs";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/db.mjs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { request as httpRequest } from "node:http";

const profile = {
  name: "Betrieb Nord",
  services: "Heizungswartung",
  serviceArea: "Berlin",
  openingHours: "Montag bis Freitag 08:00 bis 17:00",
  phone: "+493055501010",
  email: "betrieb@example.test",
  faqs: "Preise: Angebot nach Rückruf",
  appointmentRules: "Nur vorläufige Rückrufanfragen",
  escalationRules: "Bei akuter Gefahr 112",
  unknownAnswer: "Das weiß ich nicht. Ich nehme das Anliegen auf.",
  timezone: "Europe/Berlin",
  calendarHours: { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" },
};

async function setup(t, overrides = {}) {
  const config = {
    databasePath: ":memory:",
    port: 0,
    credentials: {},
    webhookSecret: "fixture-project-secret",
    publicOrigin: "https://service.example.test",
    production: false,
    privateEnrollment: true,
    enforceLifecycle: true,
    operatorPhone: "+4915000000001",
    adminEmail: "operator@example.invalid",
    operatorPassword: "fixture-operator-password",
    voiceEnabled: false,
    deliveryEnabled: false,
    ...overrides,
  };
  const app = createApp(config);
  const origin = await app.listen();
  t.after(() => app.close());
  const request = async (
    path,
    method = "GET",
    body,
    identity = {},
    headers = {},
  ) => {
    const response = await fetch(origin + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(identity.cookie
          ? { Cookie: identity.cookie, "X-CSRF-Token": identity.csrf }
          : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      data: await response.json(),
      headers: response.headers,
    };
  };
  const signIn = async (email, password) => {
    const result = await request("/api/auth/login", "POST", {
      email,
      password,
    });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return {
      cookie: result.headers.get("set-cookie").split(";")[0],
      csrf: result.data.csrfToken,
      user: result.data.user,
    };
  };
  const operator = await signIn(config.adminEmail, config.operatorPassword);
  const admin = (path, method, body) => request(path, method, body, operator);
  const provision = async (phone = "+4915111111111", name = "Betrieb Nord") => {
    const result = await admin("/api/operator/businesses", "POST", {
      businessName: name,
      phone,
      email: `owner-${phone.replace(/\D/g, "")}@example.invalid`,
      ownerVerified: true,
    });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result.data;
  };
  const approve = async (id) => {
    const patch = await admin(
      `/api/operator/businesses/${id}/profile`,
      "PATCH",
      { version: 1, patch: profile },
    );
    assert.equal(patch.status, 200, JSON.stringify(patch.data));
    const approval = await admin(
      `/api/operator/businesses/${id}/profile/approve`,
      "POST",
      { version: patch.data.version },
    );
    assert.equal(approval.status, 200, JSON.stringify(approval.data));
    const number = await admin(`/api/operator/businesses/${id}/number`, "PUT", {
      providerNumberId: `number-${id}`,
      number: id === app.firstId ? "+493055500011" : "+493055500012",
    });
    assert.equal(number.status, 200, JSON.stringify(number.data));
  };
  return {
    app,
    config,
    origin,
    request,
    signIn,
    operator,
    admin,
    provision,
    approve,
  };
}

test("Clerk owner invitations return to the invitation page", async (t) => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  t.after(() => {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  });
  const outgoing = [];
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    if (target.hostname === "127.0.0.1") return realFetch(url, options);
    assert.equal(target.hostname, "api.clerk.com");
    assert.equal(target.pathname, "/v1/invitations");
    outgoing.push({ url: String(url), body: JSON.parse(options.body) });
    return Response.json({
      object: "invitation", id: "inv_fixture", email_address: "owner@example.invalid",
      status: "pending", url: "https://clerk.example.invalid/invitation",
      created_at: Date.now(), updated_at: Date.now(), public_metadata: {},
    });
  });
  const { app, admin, provision } = await setup(t, {
    clerkSecretKey: "sk_test_fixture",
    clerkPublishableKey: "pk_test_fixture",
  });
  const { business } = await provision();
  const result = await admin(`/api/operator/businesses/${business.id}/invite`, "POST", {});
  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.equal(outgoing.length, 1);
  assert.equal(outgoing[0].body.redirect_url, "https://service.example.test/accept-invitation");
  assert.equal(outgoing[0].body.public_metadata.tenantId, business.id);
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const page = await realFetch(`${origin}/accept-invitation?__clerk_ticket=fixture`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /src="\/app.js"/);
});

test("Clerk redirects can open app documents while cross-site API requests remain blocked", async (t) => {
  const { origin } = await setup(t);
  const navigationHeaders = {
    "sec-fetch-site": "cross-site",
    "sec-fetch-mode": "navigate",
    "sec-fetch-dest": "document",
  };
  const request = (path, method = "GET", headers = {}) =>
    new Promise((resolve, reject) => {
      const req = httpRequest(origin + path, {
        method,
        headers: { ...navigationHeaders, ...headers },
      }, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => { body += chunk; });
        response.on("end", () => resolve({ status: response.statusCode, body }));
        response.on("error", reject);
      });
      req.on("error", reject);
      req.end();
    });
  for (const path of ["/", "/admin", "/accept-invitation?__clerk_ticket=fixture"]) {
    const response = await request(path);
    assert.equal(response.status, path === "/" ? 303 : 200, path);
    if (path !== "/") assert.match(response.body, /src="\/app.js"/);
  }
  assert.equal((await request("/", "HEAD")).status, 303);
  for (const path of ["/api", "/api/health", "/api/auth/config", "/api/session", "/api/state"]) {
    assert.equal((await request(path)).status, 403, path);
  }
  assert.equal((await request("/accept-invitation", "POST")).status, 403);
  assert.equal((await request("/", "GET", { "sec-fetch-dest": "iframe" })).status, 403);
  assert.equal((await request("/", "GET", { "sec-fetch-mode": "cors" })).status, 403);
  assert.equal((await request("/", "GET", { Origin: "https://untrusted.example" })).status, 403);
  assert.equal((await request("/", "GET", { Host: "untrusted.example" })).status, 403);
});

test("private operator creates two isolated businesses and owners enroll only with single-use invitations", async (t) => {
  const { request, admin, provision } = await setup(t);
  assert.equal(
    (
      await request("/api/auth/register", "POST", {
        businessName: "Intruder",
        phone: "+4915000000010",
        password: "fixture-strong-password",
      })
    ).status,
    403,
  );
  const a = await provision();
  const b = await provision("+4915222222222", "Betrieb Süd");
  const accept = await request("/api/auth/accept-invite", "POST", {
    token: a.invite.token,
    password: "fixture-owner-password",
  });
  assert.equal(accept.status, 200);
  const owner = {
    cookie: accept.headers.get("set-cookie").split(";")[0],
    csrf: accept.data.csrfToken,
  };
  assert.equal(
    (
      await request("/api/auth/accept-invite", "POST", {
        token: a.invite.token,
        password: "fixture-owner-password",
      })
    ).status,
    403,
  );
  assert.equal(
    (await request("/api/operator", "GET", undefined, owner)).status,
    403,
  );
  assert.equal(
    (
      await request(
        `/api/operator/businesses/${b.business.id}/state`,
        "GET",
        undefined,
        owner,
      )
    ).status,
    403,
  );
  const state = await request("/api/state", "GET", undefined, owner);
  assert.equal(state.data.business.id, a.business.id);
  assert.equal(JSON.stringify(state.data).includes("Betrieb Süd"), false);
  assert.equal((await admin("/api/operator")).data.businesses.length, 2);
});

test("invitation renewal revokes old sessions and tokens; expired invite cannot claim an account", async (t) => {
  const { app, request, admin, provision } = await setup(t);
  const a = await provision();
  const accept = await request("/api/auth/accept-invite", "POST", {
    token: a.invite.token,
    password: "fixture-owner-password",
  });
  const owner = {
    cookie: accept.headers.get("set-cookie").split(";")[0],
    csrf: accept.data.csrfToken,
  };
  assert.equal(
    (await request("/api/state", "GET", undefined, owner)).status,
    200,
  );
  const renewed = await admin(
    `/api/operator/businesses/${a.business.id}/invite`,
    "POST",
    {},
  );
  assert.equal(renewed.status, 201);
  assert.equal(
    (await request("/api/state", "GET", undefined, owner)).status,
    401,
  );
  app.db
    .prepare("UPDATE invitations SET expires_at=0 WHERE tenant_id=?")
    .run(a.business.id);
  assert.equal(
    (
      await request("/api/auth/accept-invite", "POST", {
        token: renewed.data.token,
        password: "fixture-other-password",
      })
    ).status,
    403,
  );
});

test("activation requires verified owner, approved facts and a unique number, with no billing or trial gate", async (t) => {
  const { app, admin, provision, approve } = await setup(t);
  const a = await provision();
  app.firstId = a.business.id;
  const route = `/api/operator/businesses/${a.business.id}`;
  assert.equal((await admin(route, "PATCH", { status: "active" })).status, 409);
  await approve(a.business.id);
  assert.equal((await admin(route, "PATCH", { status: "active" })).status, 200);
  const b = await provision("+4915222222222", "Betrieb Süd");
  assert.equal(
    (
      await admin(`/api/operator/businesses/${b.business.id}/number`, "PUT", {
        providerNumberId: `number-${a.business.id}`,
        number: "+493055500011",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await admin(route, "PATCH", {
        status: "suspended",
        note: "Operator stop",
      })
    ).status,
    200,
  );
  assert.equal(
    (await admin(route + "/state")).data.service.status,
    "suspended",
  );
  assert.equal(
    (await admin(route, "PATCH", { ownerVerified: false })).status,
    200,
  );
  assert.equal((await admin(route, "PATCH", { status: "active" })).status, 409);
  assert.ok(
    app.db
      .prepare("SELECT COUNT(*) AS count FROM operator_audit WHERE tenant_id=?")
      .get(a.business.id).count >= 5,
  );
});

test("voice uses approved snapshot, admission limits infrastructure concurrency, suspension blocks new calls but saves final reports", async (t) => {
  const { app, admin, provision, approve, request } = await setup(t, {
    voiceEnabled: true,
    maxConcurrentCalls: 1,
    maxConcurrentCallsPerBusiness: 1,
  });
  const a = await provision();
  app.firstId = a.business.id;
  await approve(a.business.id);
  const route = `/api/operator/businesses/${a.business.id}`;
  await admin(route, "PATCH", { status: "active" });
  const hook = (type, callId = "call-a", extra = {}) =>
    request(
      "/webhooks/vapi",
      "POST",
      {
        message: {
          type,
          call: { id: callId, phoneNumberId: `number-${a.business.id}` },
          ...extra,
        },
      },
      undefined,
      { "x-vapi-secret": "fixture-project-secret" },
    );
  const first = await hook("assistant-request");
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.match(first.data.assistant.firstMessage, /Ich bin eine KI/);
  assert.equal((await hook("assistant-request", "call-overflow")).status, 503);
  let saved = getProfile(app.db, a.business.id);
  saved = updateProfile(
    app.db,
    a.business.id,
    saved.version,
    { services: "NUR ENTWURF" },
    "web",
  );
  const knowledge = await hook("tool-calls", "call-a", {
    toolCallList: [
      {
        id: "tool-a",
        function: {
          name: "wissen_durchsuchen",
          arguments: { frage: "Leistungen?" },
        },
      },
    ],
  });
  assert.match(knowledge.data.results[0].result, /Heizungswartung/);
  assert.doesNotMatch(knowledge.data.results[0].result, /NUR ENTWURF/);
  await admin(route, "PATCH", { status: "suspended" });
  assert.equal((await hook("assistant-request", "call-new")).status, 403);
  assert.equal(
    (await hook("tool-calls", "call-a", { toolCallList: [] })).status,
    403,
  );
  assert.equal(
    (
      await hook("end-of-call-report", "call-a", {
        analysis: { summary: "Wartung erfragt" },
        startedAt: "2026-12-07T10:00:00Z",
        endedAt: "2026-12-07T10:02:00Z",
        cost: 0.23,
      })
    ).status,
    200,
  );
  const state = (await admin(route + "/state")).data;
  assert.equal(state.calls[0].summary, "Wartung erfragt");
  assert.equal(state.usage.minutes, 2);
  assert.equal(state.usage.cost, 0.23);
  assert.equal(state.usage.monthlyLimit, null);
});

test("disabled voice rejects new assistant requests and protected monitor reveals no metrics to anonymous clients", async (t) => {
  const { app, admin, provision, approve, request } = await setup(t, {
    monitoringToken: "fixture-monitor-token",
  });
  const a = await provision();
  app.firstId = a.business.id;
  await approve(a.business.id);
  await admin(`/api/operator/businesses/${a.business.id}`, "PATCH", {
    status: "active",
  });
  const result = await request(
    "/webhooks/vapi",
    "POST",
    {
      message: {
        type: "assistant-request",
        call: { id: "no-call", phoneNumberId: `number-${a.business.id}` },
      },
    },
    undefined,
    { "x-vapi-secret": "fixture-project-secret" },
  );
  assert.equal(result.status, 503);
  assert.equal((await request("/api/monitor")).status, 403);
  assert.equal(
    (
      await request("/api/monitor", "GET", undefined, undefined, {
        Authorization: "Bearer fixture-monitor-token",
      })
    ).status,
    200,
  );
});

test("failed or stale backups make the authenticated monitoring endpoint unhealthy", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "werk-monitor-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    join(directory, "status.json"),
    JSON.stringify({ failed: true, lastFailureAt: new Date().toISOString() }),
  );
  const { request } = await setup(t, {
    dataDir: directory,
    backupDirectory: directory,
    backupsEnabled: true,
    backupIntervalMs: 3600000,
    monitoringToken: "fixture-monitor-token",
  });
  const result = await request("/api/monitor", "GET", undefined, undefined, {
    Authorization: "Bearer fixture-monitor-token",
  });
  assert.equal(result.status, 503);
  assert.equal(result.data.ok, false);
  assert.equal(result.data.storage.backup.failed, true);
  assert.equal(result.data.storage.backup.stale, true);
});

test("operator text setup reaches selected business; voice upload still requires explicit consent", async (t) => {
  const { admin, provision } = await setup(t);
  const a = await provision();
  const result = await admin(
    `/api/operator/businesses/${a.business.id}/profile/extract`,
    "POST",
    { text: "Leistungen: Sanitär und Heizung", version: 1 },
  );
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.match(result.data.draft.services, /Sanitär/);
  const voice = await admin(
    `/api/operator/businesses/${a.business.id}/voice/transcribe`,
    "POST",
    {},
  );
  assert.equal(voice.status, 422);
});

test("missing end reports recover through read-only provider lookup and produce exactly one saved summary", async (t) => {
  const { app, admin, provision, approve, request, config } = await setup(t, {
    voiceEnabled: true,
    credentials: { VAPI_API_KEY: "fixture-vapi" },
  });
  const a = await provision();
  app.firstId = a.business.id;
  await approve(a.business.id);
  await admin(`/api/operator/businesses/${a.business.id}`, "PATCH", {
    status: "active",
  });
  await request(
    "/webhooks/vapi",
    "POST",
    {
      message: {
        type: "assistant-request",
        call: { id: "call-recover", phoneNumberId: `number-${a.business.id}` },
      },
    },
    undefined,
    { "x-vapi-secret": "fixture-project-secret" },
  );
  app.db.prepare("UPDATE calls SET status='report_missing'").run();
  let requests = 0;
  const result = await reconcileCalls(app.db, config, {
    fetchImpl: async (url, options) => {
      requests++;
      assert.match(url, /\/call\/call-recover$/);
      assert.equal(options.method, undefined);
      return Response.json({
        id: "call-recover",
        status: "ended",
        analysis: { summary: "Recovered" },
        cost: 0.2,
        startedAt: "2026-12-07T10:00:00Z",
        endedAt: "2026-12-07T10:01:00Z",
      });
    },
  });
  assert.equal(result.recovered, 1);
  await reconcileCalls(app.db, config, {
    fetchImpl: () => {
      throw Error("Should not call again");
    },
  });
  assert.equal(requests, 1);
  assert.equal(
    app.db
      .prepare("SELECT COUNT(*) AS n FROM outbox WHERE kind='summary'")
      .get().n,
    1,
  );
});

test("retention keeps recent idempotent results and exports never include sessions, passwords or invitation secrets", async (t) => {
  const { app, admin, provision } = await setup(t);
  const a = await provision();
  idempotent(app.db, a.business.id, "fixture", "recent", {}, () => ({
    success: true,
  }));
  app.db
    .prepare("INSERT INTO messages VALUES(?,?,?,?,?,?)")
    .run(
      randomUUID(),
      a.business.id,
      "owner",
      "old private content",
      "web",
      "2020-01-01T00:00:00.000Z",
    );
  applyRetention(app.db);
  assert.equal(
    app.db.prepare("SELECT COUNT(*) AS count FROM idempotency").get().count,
    1,
  );
  assert.equal(
    app.db.prepare("SELECT COUNT(*) AS count FROM messages").get().count,
    0,
  );
  const exported = await admin(
    `/api/operator/businesses/${a.business.id}/export`,
  );
  assert.equal(exported.status, 200);
  assert.doesNotMatch(
    JSON.stringify(exported.data),
    /password_hash|token_hash|csrf|old private content/,
  );
});

test("migration preserves existing account and approved facts; newer schemas are rejected", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "werk-migration-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "legacy.sqlite");
  const old = new DatabaseSync(path);
  old.exec(
    "CREATE TABLE businesses (id TEXT PRIMARY KEY,name TEXT NOT NULL,owner_phone TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,phone_verified INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL)",
  );
  old
    .prepare(
      "INSERT INTO businesses VALUES('legacy','Old owner','+4915000000010','unused',0,'2026-01-01')",
    )
    .run();
  old.exec(
    "CREATE TABLE profiles(tenant_id TEXT PRIMARY KEY,draft TEXT NOT NULL,approved TEXT,version INTEGER NOT NULL DEFAULT 1,approved_version INTEGER,updated_at TEXT NOT NULL)",
  );
  old
    .prepare("INSERT INTO profiles VALUES('legacy',?,?,2,2,'2026-01-01')")
    .run(JSON.stringify(profile), JSON.stringify(profile));
  old.close();
  const migrated = openDatabase(path);
  assert.equal(
    migrated.prepare("SELECT name FROM businesses WHERE id='legacy'").get()
      .name,
    "Old owner",
  );
  assert.equal(
    migrated
      .prepare("SELECT role FROM business_access WHERE tenant_id='legacy'")
      .get().role,
    "owner",
  );
  assert.equal(
    getProfile(migrated, "legacy").approved.services,
    "Heizungswartung",
  );
  assert.equal(migrated.prepare("PRAGMA user_version").get().user_version, 2);
  assert.equal(
    migrated.prepare("SELECT owner_email,clerk_user_id FROM businesses WHERE id='legacy'").get().owner_email,
    null,
  );
  migrated.exec("PRAGMA user_version=999");
  migrated.close();
  assert.throws(() => openDatabase(path), /newer/);
});

test("failed migration rolls back schema additions and preserves existing records", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "werk-migration-failure-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "legacy.sqlite"),
    old = new DatabaseSync(path);
  old.exec(
    "CREATE TABLE retained(value TEXT); INSERT INTO retained VALUES('keep me'); CREATE TABLE business_access(unexpected TEXT)",
  );
  const before = old
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((row) => row.name);
  old.close();
  assert.throws(() => openDatabase(path), /business_access/);
  const unchanged = new DatabaseSync(path);
  try {
    assert.deepEqual(
      unchanged
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
        )
        .all()
        .map((row) => row.name),
      before,
    );
    assert.equal(
      unchanged.prepare("SELECT value FROM retained").get().value,
      "keep me",
    );
    assert.equal(
      unchanged.prepare("PRAGMA user_version").get().user_version,
      0,
    );
  } finally {
    unchanged.close();
  }
});

test("forwarded client addresses affect login limits only through an explicitly trusted proxy", async (t) => {
  const plain = await setup(t);
  for (let index = 0; index < 11; index++) {
    const result = await plain.request(
      "/api/auth/login",
      "POST",
      { email: "unknown@example.invalid", password: "wrong-password" },
      undefined,
      { "x-forwarded-for": `192.0.2.${index + 1}` },
    );
    assert.equal(result.status, 401);
  }
  assert.equal(
    (
      await plain.request(
        "/api/auth/login",
        "POST",
        { email: "unknown@example.invalid", password: "wrong-password" },
        undefined,
        { "x-forwarded-for": "198.51.100.1" },
      )
    ).status,
    429,
  );
  const proxied = await setup(t, { trustedProxyAddresses: ["127.0.0.1"] });
  for (let index = 0; index < 12; index++) {
    const result = await proxied.request(
      "/api/auth/login",
      "POST",
      { email: "unknown@example.invalid", password: "wrong-password" },
      undefined,
      { "x-forwarded-for": `192.0.2.${index + 1}, 198.51.100.10` },
    );
    assert.equal(result.status, 401);
  }
  assert.equal(
    (
      await proxied.request(
        "/api/auth/login",
        "POST",
        { email: "unknown@example.invalid", password: "wrong-password" },
        undefined,
        { "x-forwarded-for": "192.0.2.99, 198.51.100.10" },
      )
    ).status,
    429,
  );
  assert.equal(
    (
      await proxied.request(
        "/api/auth/login",
        "POST",
        { email: "unknown@example.invalid", password: "wrong-password" },
        undefined,
        { "x-forwarded-for": "198.51.100.11" },
      )
    ).status,
    401,
  );
});


test("invited owners sign back in with their normalized email, not their phone", async (t) => {
  const { request, provision } = await setup(t);
  const a = await provision();
  const b = await provision("+4915222222222", "Betrieb Süd");
  const password = "fixture-owner-email-password";
  assert.equal((await request("/api/auth/accept-invite", "POST", {
    token: a.invite.token, password,
  })).status, 200);
  const signedIn = await request("/api/auth/login", "POST", {
    email: `  ${a.business.email.toUpperCase()}  `, password,
  });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data.user.id, a.business.id);
  const wrongPassword = await request("/api/auth/login", "POST", {
    email: a.business.email, password: "incorrect-password",
  });
  const unknownEmail = await request("/api/auth/login", "POST", {
    email: "unknown@example.invalid", password,
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.equal(wrongPassword.data.error, unknownEmail.data.error);
  assert.equal((await request("/api/auth/login", "POST", {
    email: b.business.email, password,
  })).status, 401);
  assert.equal((await request("/api/auth/login", "POST", {
    phone: a.business.phone, password,
  })).status, 400);
});


test("existing operators gain email login without changing their account or password", async (t) => {
  const { app, request, operator } = await setup(t);
  app.db.prepare("UPDATE businesses SET owner_email=NULL WHERE id=?").run(operator.user.id);
  assert.throws(() => bootstrapOperator(app.db, {}), /Set ADMIN_EMAIL/);
  bootstrapOperator(app.db, { adminEmail: "operator@example.invalid" });
  bootstrapOperator(app.db, {});
  const result = await request("/api/auth/login", "POST", {
    email: "operator@example.invalid", password: "fixture-operator-password",
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.user.id, operator.user.id);
  assert.equal(result.data.user.role, "operator");
});

test("operator can configure a customer's WhatsApp recipient and cannot provision a conflicting account", async (t) => {
  const { app, admin, provision } = await setup(t);
  const a = await provision();
  const recipient = "+4915333333333";
  const route = `/api/operator/businesses/${a.business.id}/whatsapp/recipient`;
  assert.equal((await admin(route, "POST", { phone: recipient })).status, 200);
  assert.equal((await admin(`/api/operator/businesses/${a.business.id}/state`)).data.whatsapp.recipient, recipient);
  assert.equal((await admin("/api/operator/businesses", "POST", {
    businessName: "Conflicting owner", phone: recipient, email: "collision@example.invalid",
  })).status, 409);
  app.db.prepare("INSERT INTO outbox VALUES(?,?,?,?,?,?,?)").run(
    "in-flight", a.business.id, "summary", "{}", "sending", "Provider request in flight", new Date().toISOString(),
  );
  assert.equal((await admin(route, "POST", { phone: "+4915444444444" })).status, 409);
  assert.equal((await admin(`/api/operator/businesses/${a.business.id}/state`)).data.whatsapp.recipient, recipient);
});

test("website approvals require operator CSRF and revocation also blocks existing local sessions", async (t) => {
  const { app, origin, admin, provision, operator, request } = await setup(t);
  const entry = await provision();
  const email = entry.business.email;
  const enrolled = await request("/api/auth/accept-invite", "POST", {
    token: entry.invite.token, password: "fixture-owner-password",
  });
  assert.equal(enrolled.status, 200);
  const owner = { cookie: enrolled.headers.get("set-cookie").split(";")[0], csrf: enrolled.data.csrfToken };
  assert.equal((await request("/api/state", "GET", undefined, owner)).status, 200);
  assert.equal((await request("/api/operator/website-access", "GET", undefined, owner)).status, 403);
  assert.equal((await request("/api/operator/website-access", "POST", { email: "csrf@example.invalid" }, { cookie: operator.cookie })).status, 403);
  assert.equal(app.db.prepare("SELECT email FROM website_allowlist WHERE email=?").get("csrf@example.invalid"), undefined);
  assert.equal((await admin("/api/operator/website-access", "DELETE", { email })).status, 200);
  assert.equal((await request("/api/state", "GET", undefined, owner)).status, 401);
  const page = await fetch(origin + "/", { headers: { Cookie: owner.cookie }, redirect: "manual" });
  assert.equal(page.status, 303);
  assert.equal((await request("/api/auth/login", "POST", { email, password: "fixture-owner-password" })).status, 403);
  assert.equal((await request("/api/auth/accept-invite", "POST", { token: entry.invite.token, password: "fixture-owner-password" })).status, 403);
  assert.equal((await admin("/api/operator/website-access", "POST", { email })).status, 200);
  assert.equal((await request("/api/state", "GET", undefined, owner)).status, 200);
});
