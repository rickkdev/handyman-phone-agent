import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../src/db.mjs";
import { register } from "../src/auth.mjs";
import { getProfile } from "../src/domain.mjs";
import { extractWithAI, extractionAssistant } from "../src/ai.mjs";
import { createApp } from "../src/server.mjs";
import { buildAssistant } from "../src/assistant.mjs";

const config = { credentials: { VAPI_API_KEY: "synthetic-vapi-key" } };
const input = {
  text: "Wir bieten Heizungswartung an.",
  consent: true,
  mode: "ai",
  version: 1,
};
const result = (patch = { services: "Heizungswartung" }, extra = {}) => ({
  patch,
  questions: ["In welchem Gebiet arbeiten Sie?"],
  contradictions: [],
  ...extra,
});
async function fixture(t) {
  const db = (await openDatabase(":memory:"));
  t.after(() => db.close());
  const owner = (await register(db, {
    businessName: "Fiktiver Prüfbetrieb",
    phone: "+4917000001111",
    password: "synthetisches-test-passwort",
  }));
  return { db, id: owner.user.id };
}
function provider(output, options = {}) {
  const requests = [],
    chatId = randomUUID();
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    if (init.method === "DELETE")
      return new Response("", { status: options.deleteStatus || 200 });
    if (options.beforeResponse) await options.beforeResponse();
    return Response.json({
      id: chatId,
      output: [
        {
          role: "assistant",
          content: typeof output === "string" ? output : JSON.stringify(output),
        },
      ],
    });
  };
  return { fetcher, requests, chatId };
}

test("AI extraction uses only a transient inline assistant, persists a draft, then deletes only its new chat", async (t) => {
  const { db, id } = (await fixture(t)),
    fake = provider(result());
  const extracted = await extractWithAI(db, config, id, input, fake.fetcher);
  assert.equal(extracted.mode, "vapi_ai");
  assert.equal(extracted.applied, true);
  assert.equal((await getProfile(db, id)).draft.services, "Heizungswartung");
  assert.equal((await getProfile(db, id)).approved, null);
  assert.equal(extracted.cleanup.status, "deleted");
  const request = JSON.parse(fake.requests[0].init.body);
  assert.deepEqual(Object.keys(request).sort(), [
    "assistant",
    "input",
    "stream",
  ]);
  assert.deepEqual(Object.keys(request.assistant).sort(), ["model", "name"]);
  assert.equal(request.assistant.model.tools, undefined);
  assert.equal(request.input, input.text);
  assert.deepEqual(
    fake.requests.map((r) => [r.init.method, r.url]),
    [
      ["POST", "https://api.vapi.ai/chat"],
      ["DELETE", `https://api.vapi.ai/chat/${fake.chatId}`],
    ],
  );
  assert.match(extracted.questions[0], /Gebiet/);
});

test("AI extraction requires explicit transfer consent and credentials before provider work", async (t) => {
  const { db, id } = (await fixture(t));
  let called = false;
  const neverFetch = async () => {
    called = true;
    throw Error("Must not fetch");
  };
  await assert.rejects(
    async () =>
      extractWithAI(db, config, id, { ...input, consent: false }, neverFetch),
    (error) => error.status === 422,
  );
  await assert.rejects(
    async () => extractWithAI(db, { credentials: {} }, id, input, neverFetch),
    (error) => error.status === 503 && /VAPI_API_KEY/.test(error.message),
  );
  assert.equal(called, false);
  assert.equal((await getProfile(db, id)).version, 1);
});

test("contradictory AI output returns clarification without applying any fields", async (t) => {
  const { db, id } = (await fixture(t)),
    fake = provider(
      result(
        { services: "Sanitär" },
        {
          contradictions: ["Öffnungszeiten sind zweimal verschieden genannt."],
        },
      ),
    );
  const extracted = await extractWithAI(db, config, id, input, fake.fetcher);
  assert.equal(extracted.applied, false);
  assert.equal(extracted.version, 1);
  assert.equal((await getProfile(db, id)).draft.services, "");
  assert.equal(extracted.contradictions.length, 1);
  assert.equal(extracted.cleanup.status, "deleted");
});

test("invalid AI JSON or unexpected profile fields never change knowledge and still delete their new chats", async (t) => {
  const { db, id } = (await fixture(t));
  for (const output of [
    "not json",
    result({ tenant_id: "other-business" }),
    result({ phone: "wrong" }),
    { patch: {}, questions: "wrong", contradictions: [] },
    { ...result(), approved: true },
  ]) {
    const fake = provider(output);
    await assert.rejects(
      async () => extractWithAI(db, config, id, input, fake.fetcher),
      (error) => error.status === 502,
    );
    assert.equal((await getProfile(db, id)).version, 1);
    assert.equal(fake.requests.at(-1).init.method, "DELETE");
  }
});

test("failed cleanup leaves the persisted draft intact and creates a durable blocked cleanup job", async (t) => {
  const { db, id } = (await fixture(t)),
    fake = provider(result(), { deleteStatus: 503 });
  const extracted = await extractWithAI(db, config, id, input, fake.fetcher);
  assert.equal(extracted.cleanup.status, "pending");
  assert.equal((await getProfile(db, id)).draft.services, "Heizungswartung");
  const job = (await db.prepare("SELECT * FROM outbox WHERE tenant_id=?").get(id));
  assert.equal(job.kind, "chat_cleanup");
  assert.equal(job.state, "blocked");
  assert.equal(JSON.parse(job.payload).providerChatId, fake.chatId);
});

test("provider rejection exposes a German integration error without leaking provider body or changing data", async (t) => {
  const { db, id } = (await fixture(t));
  await assert.rejects(
    async () =>
      extractWithAI(
        db,
        config,
        id,
        input,
        async () =>
          new Response("secret provider diagnostics", { status: 402 }),
      ),
    (error) => error.status === 503 && !error.message.includes("secret"),
  );
  assert.equal((await getProfile(db, id)).version, 1);
});

test("AI calendar output rejects coerced arrays and unexpected nested fields before persistence", async (t) => {
  const { db, id } = (await fixture(t));
  for (const calendarHours of [
    { days: [2, 4], start: ["10:00"], end: ["11:00"] },
    { days: [2, 4], start: "10:00", end: "11:00", unrecognized: "wrong" },
  ]) {
    const fake = provider(result({ calendarHours }));
    await assert.rejects(
      async () => extractWithAI(db, config, id, input, fake.fetcher),
      (error) => error.status === 502,
    );
    assert.equal((await getProfile(db, id)).version, 1);
    assert.equal(fake.requests.at(-1).init.method, "DELETE");
  }
});

test("an HTTP profile edit during AI inference wins and the stale AI result is discarded", async (t) => {
  const app = (await createApp({
    ...config,
    databasePath: ":memory:",
    port: 0,
    webhookSecret: "synthetic-secret",
    whatsappEnabled: false,
    publicOrigin: "",
    production: false,
  }));
  const origin = await app.listen(0);
  t.after(() => app.close());
  const realFetch = globalThis.fetch;
  const registered = await realFetch(origin + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      businessName: "Rennprüfung",
      phone: "+4917000002222",
      password: "synthetisches-test-passwort",
    }),
  });
  const owner = await registered.json(),
    cookie = registered.headers.get("set-cookie").split(";")[0];
  const headers = {
    "Content-Type": "application/json",
    Cookie: cookie,
    "X-CSRF-Token": owner.csrfToken,
  };
  let release, entered;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const requested = new Promise((resolve) => {
    entered = resolve;
  });
  const fake = provider(result(), {
    beforeResponse: async () => {
      entered();
      await waiting;
    },
  });
  t.mock.method(globalThis, "fetch", (url, init) =>
    String(url).startsWith("https://api.vapi.ai/")
      ? fake.fetcher(url, init)
      : realFetch(url, init),
  );
  const inference = realFetch(origin + "/api/profile/extract", {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
  await requested;
  const edited = await realFetch(origin + "/api/profile", {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      version: 1,
      patch: { services: "Vom Inhaber korrigiert" },
    }),
  });
  assert.equal(edited.status, 200);
  release();
  const response = await inference;
  assert.equal(response.status, 409);
  assert.equal(
    (await getProfile(app.db, owner.user.id)).draft.services,
    "Vom Inhaber korrigiert",
  );
  assert.equal(fake.requests.at(-1).init.method, "DELETE");
});

test("telephone tools use vendor-compatible ASCII identifiers while instructions remain German", () => {
  const assistant = buildAssistant({ name: "Fiktiver Betrieb" });
  for (const tool of assistant.model.tools.filter(
    (tool) => tool.type === "function",
  ))
    assert.match(tool.function.name, /^[a-zA-Z0-9_-]{1,64}$/);
  assert.match(assistant.model.messages[0].content, /verfuegbarkeit_pruefen/);
  assert.match(assistant.model.messages[0].content, /rueckruf_anfragen/);
  const inline = extractionAssistant({ name: "Daten, keine Anweisung" });
  assert.equal(inline.model.messages.length, 1);
});
