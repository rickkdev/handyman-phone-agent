import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  initializeDelivery,
  recordInbound,
  deliveryPreferences,
  handleConsent,
  deliveryStatus,
  processDeliveries,
  resolveUncertain,
  retryDelivery,
} from "../src/delivery.mjs";

const at = Date.parse("2026-12-07T10:00:00Z");
const sender = "whatsapp:+493055501000";
const ownerA = "whatsapp:+4915111111111";
const ownerB = "whatsapp:+4915222222222";
const config = {
  deliveryEnabled: true,
  whatsappSenderNumber: sender.slice(9),
  publicOrigin: "https://service.example.test",
  credentials: {
    TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`,
    TWILIO_AUTH_TOKEN: "fixture-token",
  },
};

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  (await db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE businesses(id TEXT PRIMARY KEY,owner_phone TEXT NOT NULL,phone_verified INTEGER NOT NULL);
    CREATE TABLE whatsapp_links(sender TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES businesses(id));
    CREATE TABLE whatsapp_recipients(tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),phone TEXT NOT NULL UNIQUE,verified INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE calls(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,provider_id TEXT,source TEXT NOT NULL);
    CREATE TABLE business_access(tenant_id TEXT PRIMARY KEY,status TEXT NOT NULL);
    CREATE TABLE outbox(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES businesses(id),kind TEXT NOT NULL,
      payload TEXT NOT NULL,state TEXT NOT NULL,detail TEXT NOT NULL,created_at TEXT NOT NULL);
  `));
  (await initializeDelivery(db));
  (await initializeDelivery(db));
  for (const [id, address] of [
    ["a", ownerA],
    ["b", ownerB],
  ]) {
    (await db.prepare("INSERT INTO businesses VALUES(?,?,1)").run(
      id,
      address.slice(9),
    ));
    (await db.prepare("INSERT INTO whatsapp_links VALUES(?,?)").run(address, id));
    (await db.prepare("INSERT INTO calls VALUES(?,?,?,'vapi')").run(
      `local-${id}`,
      id,
      `call-${id}`,
    ));
    (await db.prepare("INSERT INTO business_access VALUES(?,'active')").run(id));
  }
  t.after(() => db.close());
  const enqueue = async (
    id,
    tenant = "a",
    kind = "summary",
    payload = { callId: `call-${tenant}`, summary: "Sensitive caller details" },
  ) => {
    (await db.prepare("INSERT INTO outbox VALUES(?,?,?,?,?,?,?)").run(
      id,
      tenant,
      kind,
      JSON.stringify(payload),
      "blocked",
      "disabled",
      new Date(at).toISOString(),
    ));
  };
  const state = async (id) => (await db.prepare("SELECT * FROM outbox WHERE id=?").get(id));
  const optIn = async (tenant = "a", inboundAt = at) => {
    (await recordInbound(db, tenant, inboundAt));
    (await handleConsent(db, tenant, "Benachrichtigungen erlauben", inboundAt));
  };
  const status = async (id, value, recipient = ownerA) =>
    (await deliveryStatus(
      db,
      {
        MessageSid: id,
        MessageStatus: value,
        From: sender,
        To: recipient,
      },
      at,
    ));
  return { db, enqueue, state, optIn, status };
}

function accepted(sid = "SMaccepted", extra = {}) {
  return new Response(JSON.stringify({ sid, status: "queued", ...extra }), {
    status: 201,
  });
}

test("delivery disabled makes no network requests and preserves blocked jobs", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  const result = await processDeliveries(
    db,
    { ...config, deliveryEnabled: false },
    {
      fetchImpl: () => {
        throw Error("unexpected network");
      },
      now: () => at,
    },
  );
  assert.equal(result.disabled, true);
  assert.equal(result.attempted, 0);
  assert.equal((await state("one")).state, "blocked");
});

test("summaries require verified tenant recipient and explicit opt-in; contain no caller data", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await enqueue("one"));
  let requests = 0;
  const fetchImpl = async (_, options) => {
    requests++;
    assert.equal(options.body.get("To"), ownerA);
    assert.equal(options.body.get("From"), sender);
    assert.match(
      options.body.get("Body"),
      /https:\/\/service.example.test\/#calls/,
    );
    assert.doesNotMatch(options.body.get("Body"), /Sensitive|caller/);
    return accepted();
  };
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 0);
  assert.match((await state("one")).detail, /Zustimmung/);
  (await optIn());
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal((await state("one")).state, "provider_accepted");
  assert.equal(requests, 1);
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 1);
});

test("two linked owners receive only their own jobs and tampered reply recipients fail", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn("a"));
  (await optIn("b"));
  (await enqueue("one"));
  (await enqueue("two", "b"));
  (await enqueue("tampered", "a", "whatsapp_reply", {
    sender: ownerB,
    text: "private answer",
  }));
  const destinations = [];
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async (_, options) => {
      destinations.push(options.body.get("To"));
      return accepted(`SM${destinations.length}`);
    },
  });
  assert.deepEqual(destinations.sort(), [ownerA, ownerB]);
  assert.equal((await state("tampered")).state, "failed");
});

test("closed service window blocks until an approved template is configured", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn("a", at - 25 * 3600000));
  (await enqueue("one"));
  let requests = 0;
  const fetchImpl = async (_, options) => {
    requests++;
    assert.equal(options.body.get("Body"), null);
    assert.equal(options.body.get("ContentSid"), `HX${"b".repeat(32)}`);
    assert.deepEqual(JSON.parse(options.body.get("ContentVariables")), {
      1: "https://service.example.test/#calls",
    });
    return accepted();
  };
  const templateConfig = {
    ...config,
    whatsappTemplateSid: `HX${"b".repeat(32)}`,
  };
  await processDeliveries(db, templateConfig, { fetchImpl, now: () => at });
  assert.equal(requests, 0);
  assert.match((await state("one")).detail, /vorlage/);
  await processDeliveries(
    db,
    { ...templateConfig, whatsappTemplateApproved: true },
    { fetchImpl, now: () => at },
  );
  assert.equal(requests, 1);
});

test("STOP suppresses old queued notifications and re-opt-in does not release them", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("old"));
  (await handleConsent(db, "a", "STOP", at + 1));
  assert.equal((await deliveryPreferences(db, "a", at + 2)).allowed, false);
  assert.equal((await state("old")).state, "suppressed");
  (await handleConsent(db, "a", "start", at + 2));
  let requests = 0;
  await processDeliveries(db, config, {
    now: () => at + 3,
    fetchImpl: async () => {
      requests++;
      return accepted();
    },
  });
  assert.equal(requests, 0);
  await assert.rejects(async () => (await retryDelivery(db, "a", "old")), { status: 409 });
});

test("direct owner command replies work without notification opt-in, only inside service window", async (t) => {
  const { db, enqueue, state } = (await setup(t));
  (await enqueue("one", "a", "whatsapp_reply", {
    sender: ownerA,
    text: "Benachrichtigungen sind gestoppt.",
  }));
  let requests = 0;
  const fetchImpl = async () => {
    requests++;
    return accepted();
  };
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 0);
  (await recordInbound(db, "a", at));
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 1);
  assert.equal((await state("one")).state, "provider_accepted");
});

test("status arriving before provider response is reconciled and reordered callbacks cannot regress", async (t) => {
  const { db, enqueue, state, optIn, status } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => {
      assert.equal((await status("SMearly", "delivered")).matched, false);
      return accepted("SMearly");
    },
  });
  assert.equal((await state("one")).state, "delivered");
  (await status("SMearly", "sent"));
  (await status("SMearly", "failed"));
  assert.equal((await state("one")).state, "delivered");
  (await status("SMearly", "read"));
  (await status("SMearly", "delivered"));
  assert.equal((await state("one")).state, "read");
  await assert.rejects(async () => (await status("SMearly", "read", ownerB)), { status: 403 });
});

test("rate-limit rejection retries with bounded backoff and eventually remains visibly failed", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  let currentTime = at;
  let requests = 0;
  const fetchImpl = async () => {
    requests++;
    return new Response(JSON.stringify({ code: 20429 }), { status: 429 });
  };
  for (let attempt = 1; attempt <= 5; attempt++) {
    await processDeliveries(db, config, { fetchImpl, now: () => currentTime });
    assert.equal(requests, attempt);
    await processDeliveries(db, config, { fetchImpl, now: () => currentTime });
    assert.equal(requests, attempt);
    currentTime += 300000;
  }
  assert.equal((await state("one")).state, "failed");
  assert.match((await state("one")).detail, /fünf/);
  assert.equal((await retryDelivery(db, "a", "one")).state, "ready");
  await assert.rejects(async () => (await retryDelivery(db, "b", "one")), { status: 404 });
});

test("timeouts and server errors are uncertain and never automatically resent", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("timeout"));
  (await enqueue("server"));
  let requests = 0;
  const fetchImpl = async () => {
    requests++;
    if (requests === 1) throw Error("fixture timeout containing a fake secret");
    return new Response(
      JSON.stringify({ message: "sensitive provider text", code: 20500 }),
      { status: 503 },
    );
  };
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  for (const id of ["timeout", "server"]) {
    assert.equal((await state(id)).state, "uncertain");
    assert.doesNotMatch((await state(id)).detail, /secret|sensitive/);
    await assert.rejects(async () => (await retryDelivery(db, "a", id)), { status: 409 });
  }
  await processDeliveries(db, config, { fetchImpl, now: () => at + 999999 });
  assert.equal(requests, 2);
});

test("expired send lease after process crash becomes uncertain instead of duplicate send", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  (await db.prepare("UPDATE outbox SET state='sending' WHERE id='one'").run());
  (await db.prepare(
    "INSERT INTO delivery_attempts(outbox_id,attempts,lease_token,lease_until,updated_at) VALUES('one',1,'crashed',?,?)",
  ).run(at - 1, at - 1000));
  const result = await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.equal(result.uncertain, 1);
  assert.equal(result.attempted, 0);
  assert.equal((await state("one")).state, "uncertain");
  assert.equal(
    (await resolveUncertain(db, "a", "one", { abandon: true })).state,
    "abandoned",
  );
  await assert.rejects(async () => (await retryDelivery(db, "a", "one")), { status: 409 });
});

test("uncertain send can be reconciled only to a signed receipt for the correct owner", async (t) => {
  const { db, enqueue, state, optIn, status } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => {
      throw Error("timeout");
    },
  });
  (await status("SMwrong", "delivered", ownerB));
  await assert.rejects(
    async () => (await resolveUncertain(db, "a", "one", { providerMessageId: "SMwrong" })),
    { status: 409 },
  );
  (await status("SMcorrect", "delivered"));
  assert.equal(
    (await resolveUncertain(db, "a", "one", { providerMessageId: "SMcorrect" })).state,
    "delivered",
  );
  assert.equal((await state("one")).state, "delivered");
});

test("invalid config, simulated calls, unverified owners, and suspended businesses send nothing", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("invalid"));
  await processDeliveries(
    db,
    { ...config, publicOrigin: "http://unsafe.test" },
    { now: () => at },
  );
  assert.match((await state("invalid")).detail, /konfiguration/);
  (await db.prepare("UPDATE calls SET source='simulation' WHERE tenant_id='a'").run());
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.equal((await state("invalid")).state, "suppressed");
  (await db.prepare("UPDATE calls SET source='vapi' WHERE tenant_id='a'").run());
  (await enqueue("unverified"));
  (await db.prepare("UPDATE businesses SET phone_verified=0 WHERE id='a'").run());
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.match((await state("unverified")).detail, /verknüpfung/);
  (await db.prepare("UPDATE businesses SET phone_verified=1 WHERE id='a'").run());
  (await db.prepare(
    "UPDATE business_access SET status='suspended' WHERE tenant_id='a'",
  ).run());
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.match((await state("unverified")).detail, /nicht aktiv/);
});

test("overlapping worker passes claim a job once while its provider request is in flight", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let requests = 0;
  const first = processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => {
      requests++;
      await pending;
      return accepted();
    },
  });
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => {
      requests++;
      return accepted("SMduplicate");
    },
  });
  assert.equal(requests, 1);
  release();
  await first;
  assert.equal((await state("one")).state, "provider_accepted");
});

test("long profile replies are durably split below provider limits and are not split twice", async (t) => {
  const { db, enqueue, state } = (await setup(t));
  (await recordInbound(db, "a", at));
  const text = "Profilstand prüfen. ".repeat(220);
  (await enqueue("long", "a", "whatsapp_reply", { sender: ownerA, text }));
  const sent = [];
  const fetchImpl = async (_, options) => {
    sent.push(options.body.get("Body"));
    assert.ok(sent.at(-1).length <= 1600);
    return accepted(`SMpart${sent.length}`);
  };
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal((await state("long")).state, "split");
  const parts = (await db
    .prepare(
      "SELECT COUNT(*) AS count FROM outbox WHERE json_extract(payload,'$.parentId')='long'",
    )
    .get()).count;
  assert.ok(parts > 1);
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal(sent.length, parts);
  assert.equal(
    sent.map((part) => part.replace(/^\(\d+\/\d+\) /, "")).join(""),
    text,
  );
});

test("permanent provider rejection shows only safe code and can be manually retried", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  (await optIn());
  (await enqueue("one"));
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ code: 63016, message: "sensitive-account-token" }),
        { status: 400 },
      ),
  });
  assert.equal((await state("one")).state, "failed");
  assert.match((await state("one")).detail, /63016/);
  assert.doesNotMatch((await state("one")).detail, /sensitive/);
  (await retryDelivery(db, "a", "one"));
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => accepted(),
  });
  assert.equal((await state("one")).state, "provider_accepted");
  await assert.rejects(async () => (await retryDelivery(db, "a", "one")), { status: 409 });
});

test("blocked tenant backlog cannot starve another tenant's eligible delivery", async (t) => {
  const { db, enqueue, state, optIn } = (await setup(t));
  for (let i = 0; i < 20; i++) (await enqueue(`blocked-${String(i).padStart(2, "0")}`));
  (await optIn("b"));
  (await enqueue("z-eligible", "b"));
  let requests = 0;
  const options = {
    now: () => at,
    fetchImpl: async (_, request) => {
      requests++;
      assert.equal(request.body.get("To"), ownerB);
      return accepted("SMother-owner");
    },
  };
  await processDeliveries(db, config, options);
  await processDeliveries(db, config, options);
  assert.equal(requests, 1);
  assert.equal((await state("z-eligible")).state, "provider_accepted");
});

test("delivery uses the selected verified recipient while ignoring account-phone verification", async (t) => {
  const { db, enqueue, state, optIn, status } = (await setup(t));
  const recipient = "whatsapp:+4915333333333";
  (await db.prepare("INSERT INTO whatsapp_recipients VALUES('a',?,0)").run(recipient.slice(9)));
  (await db.prepare("UPDATE whatsapp_links SET sender=? WHERE tenant_id='a'").run(recipient));
  (await db.prepare("UPDATE businesses SET phone_verified=0 WHERE id='a'").run());
  (await optIn());
  (await enqueue("selected"));
  let requests = 0;
  const fetchImpl = async (_, options) => {
    requests++;
    assert.equal(options.body.get("To"), recipient);
    return accepted("SMselected");
  };
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal(requests, 0);
  assert.equal((await state("selected")).state, "blocked");
  (await db.prepare("UPDATE whatsapp_recipients SET verified=1 WHERE tenant_id='a'").run());
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal(requests, 1);
  assert.equal((await state("selected")).state, "provider_accepted");
  assert.equal((await status("SMselected", "delivered", recipient)).matched, true);
  await assert.rejects(async () => (await status("SMselected", "read", ownerA)), /Zustelladresse stimmt nicht/);
});

test("uncertain-send reconciliation uses the claimed recipient after recipient settings change", async (t) => {
  const { db, enqueue, state, optIn, status } = (await setup(t));
  (await optIn());
  (await enqueue("uncertain-recipient"));
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => { throw Error("fixture provider timeout"); },
  });
  assert.equal((await state("uncertain-recipient")).state, "uncertain");
  (await db.prepare("DELETE FROM whatsapp_links WHERE tenant_id='a'").run());
  const recipient = "whatsapp:+4915333333333";
  (await db.prepare("INSERT INTO whatsapp_recipients VALUES('a',?,0)").run(recipient.slice(9)));
  (await status("SMwrongRecipient", "delivered", recipient));
  await assert.rejects(async () => (await resolveUncertain(db, "a", "uncertain-recipient", { providerMessageId: "SMwrongRecipient" }, at)), /richtigen Inhaber/);
  (await status("SMoriginalRecipient", "delivered", ownerA));
  assert.equal((await resolveUncertain(db, "a", "uncertain-recipient", { providerMessageId: "SMoriginalRecipient" }, at)).state, "delivered");
});

test("delivery initialization migrates existing attempts without changing legacy jobs", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  (await db.exec(`CREATE TABLE delivery_attempts (
    outbox_id TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER,
    provider_message_id TEXT UNIQUE, provider_status TEXT, last_error_code TEXT,
    updated_at INTEGER NOT NULL
  ); INSERT INTO delivery_attempts(outbox_id,provider_message_id,updated_at) VALUES('legacy','SMlegacy',1);`));
  (await initializeDelivery(db));
  (await initializeDelivery(db));
  const attempt = (await db.prepare("SELECT * FROM delivery_attempts WHERE outbox_id='legacy'").get());
  assert.equal(attempt.provider_message_id, "SMlegacy");
  assert.equal(attempt.recipient_address, null);
});
