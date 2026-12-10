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

function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE businesses(id TEXT PRIMARY KEY,owner_phone TEXT NOT NULL,phone_verified INTEGER NOT NULL);
    CREATE TABLE whatsapp_links(sender TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES businesses(id));
    CREATE TABLE whatsapp_recipients(tenant_id TEXT PRIMARY KEY REFERENCES businesses(id),phone TEXT NOT NULL UNIQUE,verified INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE calls(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,provider_id TEXT,source TEXT NOT NULL);
    CREATE TABLE business_access(tenant_id TEXT PRIMARY KEY,status TEXT NOT NULL);
    CREATE TABLE outbox(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES businesses(id),kind TEXT NOT NULL,
      payload TEXT NOT NULL,state TEXT NOT NULL,detail TEXT NOT NULL,created_at TEXT NOT NULL);
  `);
  initializeDelivery(db);
  initializeDelivery(db);
  for (const [id, address] of [
    ["a", ownerA],
    ["b", ownerB],
  ]) {
    db.prepare("INSERT INTO businesses VALUES(?,?,1)").run(
      id,
      address.slice(9),
    );
    db.prepare("INSERT INTO whatsapp_links VALUES(?,?)").run(address, id);
    db.prepare("INSERT INTO calls VALUES(?,?,?,'vapi')").run(
      `local-${id}`,
      id,
      `call-${id}`,
    );
    db.prepare("INSERT INTO business_access VALUES(?,'active')").run(id);
  }
  t.after(() => db.close());
  const enqueue = (
    id,
    tenant = "a",
    kind = "summary",
    payload = { callId: `call-${tenant}`, summary: "Sensitive caller details" },
  ) => {
    db.prepare("INSERT INTO outbox VALUES(?,?,?,?,?,?,?)").run(
      id,
      tenant,
      kind,
      JSON.stringify(payload),
      "blocked",
      "disabled",
      new Date(at).toISOString(),
    );
  };
  const state = (id) => db.prepare("SELECT * FROM outbox WHERE id=?").get(id);
  const optIn = (tenant = "a", inboundAt = at) => {
    recordInbound(db, tenant, inboundAt);
    handleConsent(db, tenant, "Benachrichtigungen erlauben", inboundAt);
  };
  const status = (id, value, recipient = ownerA) =>
    deliveryStatus(
      db,
      {
        MessageSid: id,
        MessageStatus: value,
        From: sender,
        To: recipient,
      },
      at,
    );
  return { db, enqueue, state, optIn, status };
}

function accepted(sid = "SMaccepted", extra = {}) {
  return new Response(JSON.stringify({ sid, status: "queued", ...extra }), {
    status: 201,
  });
}

test("delivery disabled makes no network requests and preserves blocked jobs", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("one");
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
  assert.equal(state("one").state, "blocked");
});

test("summaries require verified tenant recipient and explicit opt-in; contain no caller data", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  enqueue("one");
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
  assert.match(state("one").detail, /Zustimmung/);
  optIn();
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(state("one").state, "provider_accepted");
  assert.equal(requests, 1);
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 1);
});

test("two linked owners receive only their own jobs and tampered reply recipients fail", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn("a");
  optIn("b");
  enqueue("one");
  enqueue("two", "b");
  enqueue("tampered", "a", "whatsapp_reply", {
    sender: ownerB,
    text: "private answer",
  });
  const destinations = [];
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async (_, options) => {
      destinations.push(options.body.get("To"));
      return accepted(`SM${destinations.length}`);
    },
  });
  assert.deepEqual(destinations.sort(), [ownerA, ownerB]);
  assert.equal(state("tampered").state, "failed");
});

test("closed service window blocks until an approved template is configured", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn("a", at - 25 * 3600000);
  enqueue("one");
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
  assert.match(state("one").detail, /vorlage/);
  await processDeliveries(
    db,
    { ...templateConfig, whatsappTemplateApproved: true },
    { fetchImpl, now: () => at },
  );
  assert.equal(requests, 1);
});

test("STOP suppresses old queued notifications and re-opt-in does not release them", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("old");
  handleConsent(db, "a", "STOP", at + 1);
  assert.equal(deliveryPreferences(db, "a", at + 2).allowed, false);
  assert.equal(state("old").state, "suppressed");
  handleConsent(db, "a", "start", at + 2);
  let requests = 0;
  await processDeliveries(db, config, {
    now: () => at + 3,
    fetchImpl: async () => {
      requests++;
      return accepted();
    },
  });
  assert.equal(requests, 0);
  assert.throws(() => retryDelivery(db, "a", "old"), { status: 409 });
});

test("direct owner command replies work without notification opt-in, only inside service window", async (t) => {
  const { db, enqueue, state } = setup(t);
  enqueue("one", "a", "whatsapp_reply", {
    sender: ownerA,
    text: "Benachrichtigungen sind gestoppt.",
  });
  let requests = 0;
  const fetchImpl = async () => {
    requests++;
    return accepted();
  };
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 0);
  recordInbound(db, "a", at);
  await processDeliveries(db, config, { fetchImpl, now: () => at });
  assert.equal(requests, 1);
  assert.equal(state("one").state, "provider_accepted");
});

test("status arriving before provider response is reconciled and reordered callbacks cannot regress", async (t) => {
  const { db, enqueue, state, optIn, status } = setup(t);
  optIn();
  enqueue("one");
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => {
      assert.equal(status("SMearly", "delivered").matched, false);
      return accepted("SMearly");
    },
  });
  assert.equal(state("one").state, "delivered");
  status("SMearly", "sent");
  status("SMearly", "failed");
  assert.equal(state("one").state, "delivered");
  status("SMearly", "read");
  status("SMearly", "delivered");
  assert.equal(state("one").state, "read");
  assert.throws(() => status("SMearly", "read", ownerB), { status: 403 });
});

test("rate-limit rejection retries with bounded backoff and eventually remains visibly failed", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("one");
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
  assert.equal(state("one").state, "failed");
  assert.match(state("one").detail, /fünf/);
  assert.equal(retryDelivery(db, "a", "one").state, "ready");
  assert.throws(() => retryDelivery(db, "b", "one"), { status: 404 });
});

test("timeouts and server errors are uncertain and never automatically resent", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("timeout");
  enqueue("server");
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
    assert.equal(state(id).state, "uncertain");
    assert.doesNotMatch(state(id).detail, /secret|sensitive/);
    assert.throws(() => retryDelivery(db, "a", id), { status: 409 });
  }
  await processDeliveries(db, config, { fetchImpl, now: () => at + 999999 });
  assert.equal(requests, 2);
});

test("expired send lease after process crash becomes uncertain instead of duplicate send", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("one");
  db.prepare("UPDATE outbox SET state='sending' WHERE id='one'").run();
  db.prepare(
    "INSERT INTO delivery_attempts(outbox_id,attempts,lease_token,lease_until,updated_at) VALUES('one',1,'crashed',?,?)",
  ).run(at - 1, at - 1000);
  const result = await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.equal(result.uncertain, 1);
  assert.equal(result.attempted, 0);
  assert.equal(state("one").state, "uncertain");
  assert.equal(
    resolveUncertain(db, "a", "one", { abandon: true }).state,
    "abandoned",
  );
  assert.throws(() => retryDelivery(db, "a", "one"), { status: 409 });
});

test("uncertain send can be reconciled only to a signed receipt for the correct owner", async (t) => {
  const { db, enqueue, state, optIn, status } = setup(t);
  optIn();
  enqueue("one");
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => {
      throw Error("timeout");
    },
  });
  status("SMwrong", "delivered", ownerB);
  assert.throws(
    () => resolveUncertain(db, "a", "one", { providerMessageId: "SMwrong" }),
    { status: 409 },
  );
  status("SMcorrect", "delivered");
  assert.equal(
    resolveUncertain(db, "a", "one", { providerMessageId: "SMcorrect" }).state,
    "delivered",
  );
  assert.equal(state("one").state, "delivered");
});

test("invalid config, simulated calls, unverified owners, and suspended businesses send nothing", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("invalid");
  await processDeliveries(
    db,
    { ...config, publicOrigin: "http://unsafe.test" },
    { now: () => at },
  );
  assert.match(state("invalid").detail, /konfiguration/);
  db.prepare("UPDATE calls SET source='simulation' WHERE tenant_id='a'").run();
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.equal(state("invalid").state, "suppressed");
  db.prepare("UPDATE calls SET source='vapi' WHERE tenant_id='a'").run();
  enqueue("unverified");
  db.prepare("UPDATE businesses SET phone_verified=0 WHERE id='a'").run();
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.match(state("unverified").detail, /verknüpfung/);
  db.prepare("UPDATE businesses SET phone_verified=1 WHERE id='a'").run();
  db.prepare(
    "UPDATE business_access SET status='suspended' WHERE tenant_id='a'",
  ).run();
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: () => {
      throw Error("must not send");
    },
  });
  assert.match(state("unverified").detail, /nicht aktiv/);
});

test("overlapping worker passes claim a job once while its provider request is in flight", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("one");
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
  assert.equal(state("one").state, "provider_accepted");
});

test("long profile replies are durably split below provider limits and are not split twice", async (t) => {
  const { db, enqueue, state } = setup(t);
  recordInbound(db, "a", at);
  const text = "Profilstand prüfen. ".repeat(220);
  enqueue("long", "a", "whatsapp_reply", { sender: ownerA, text });
  const sent = [];
  const fetchImpl = async (_, options) => {
    sent.push(options.body.get("Body"));
    assert.ok(sent.at(-1).length <= 1600);
    return accepted(`SMpart${sent.length}`);
  };
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal(state("long").state, "split");
  const parts = db
    .prepare(
      "SELECT COUNT(*) AS count FROM outbox WHERE json_extract(payload,'$.parentId')='long'",
    )
    .get().count;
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
  const { db, enqueue, state, optIn } = setup(t);
  optIn();
  enqueue("one");
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ code: 63016, message: "sensitive-account-token" }),
        { status: 400 },
      ),
  });
  assert.equal(state("one").state, "failed");
  assert.match(state("one").detail, /63016/);
  assert.doesNotMatch(state("one").detail, /sensitive/);
  retryDelivery(db, "a", "one");
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => accepted(),
  });
  assert.equal(state("one").state, "provider_accepted");
  assert.throws(() => retryDelivery(db, "a", "one"), { status: 409 });
});

test("blocked tenant backlog cannot starve another tenant's eligible delivery", async (t) => {
  const { db, enqueue, state, optIn } = setup(t);
  for (let i = 0; i < 20; i++) enqueue(`blocked-${String(i).padStart(2, "0")}`);
  optIn("b");
  enqueue("z-eligible", "b");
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
  assert.equal(state("z-eligible").state, "provider_accepted");
});

test("delivery uses the selected verified recipient while ignoring account-phone verification", async (t) => {
  const { db, enqueue, state, optIn, status } = setup(t);
  const recipient = "whatsapp:+4915333333333";
  db.prepare("INSERT INTO whatsapp_recipients VALUES('a',?,0)").run(recipient.slice(9));
  db.prepare("UPDATE whatsapp_links SET sender=? WHERE tenant_id='a'").run(recipient);
  db.prepare("UPDATE businesses SET phone_verified=0 WHERE id='a'").run();
  optIn();
  enqueue("selected");
  let requests = 0;
  const fetchImpl = async (_, options) => {
    requests++;
    assert.equal(options.body.get("To"), recipient);
    return accepted("SMselected");
  };
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal(requests, 0);
  assert.equal(state("selected").state, "blocked");
  db.prepare("UPDATE whatsapp_recipients SET verified=1 WHERE tenant_id='a'").run();
  await processDeliveries(db, config, { now: () => at, fetchImpl });
  assert.equal(requests, 1);
  assert.equal(state("selected").state, "provider_accepted");
  assert.equal(status("SMselected", "delivered", recipient).matched, true);
  assert.throws(() => status("SMselected", "read", ownerA), /Zustelladresse stimmt nicht/);
});

test("uncertain-send reconciliation uses the claimed recipient after recipient settings change", async (t) => {
  const { db, enqueue, state, optIn, status } = setup(t);
  optIn();
  enqueue("uncertain-recipient");
  await processDeliveries(db, config, {
    now: () => at,
    fetchImpl: async () => { throw Error("fixture provider timeout"); },
  });
  assert.equal(state("uncertain-recipient").state, "uncertain");
  db.prepare("DELETE FROM whatsapp_links WHERE tenant_id='a'").run();
  const recipient = "whatsapp:+4915333333333";
  db.prepare("INSERT INTO whatsapp_recipients VALUES('a',?,0)").run(recipient.slice(9));
  status("SMwrongRecipient", "delivered", recipient);
  assert.throws(() => resolveUncertain(db, "a", "uncertain-recipient", { providerMessageId: "SMwrongRecipient" }, at), /richtigen Inhaber/);
  status("SMoriginalRecipient", "delivered", ownerA);
  assert.equal(resolveUncertain(db, "a", "uncertain-recipient", { providerMessageId: "SMoriginalRecipient" }, at).state, "delivered");
});

test("delivery initialization migrates existing attempts without changing legacy jobs", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE delivery_attempts (
    outbox_id TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER,
    provider_message_id TEXT UNIQUE, provider_status TEXT, last_error_code TEXT,
    updated_at INTEGER NOT NULL
  ); INSERT INTO delivery_attempts(outbox_id,provider_message_id,updated_at) VALUES('legacy','SMlegacy',1);`);
  initializeDelivery(db);
  initializeDelivery(db);
  const attempt = db.prepare("SELECT * FROM delivery_attempts WHERE outbox_id='legacy'").get();
  assert.equal(attempt.provider_message_id, "SMlegacy");
  assert.equal(attempt.recipient_address, null);
});
