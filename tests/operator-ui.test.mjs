import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(
  new URL("../public/app.js", import.meta.url),
  "utf8",
).replace(/^init\(\);\r?$/m, "");

function ui(fetch = async () => Response.json({})) {
  const nodes = new Map();
  const node = (selector) => {
    if (!nodes.has(selector))
      nodes.set(selector, {
        classList: { add() {}, remove() {} },
        closest: (parent) => node(`${selector} ${parent}`),
        before() {},
        append() {},
        querySelector: (child) => node(`${selector} ${child}`),
        addEventListener(type, handler) {
          this[`on${type}`] = handler;
        },
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
      });
    return nodes.get(selector);
  };
  const context = vm.createContext({
    document: {
      querySelector: node,
      querySelectorAll: () => [],
      createElement: () => ({ append() {}, before() {} }),
    },
    location: {
      hash: "#overview",
      origin: "http://127.0.0.1",
      replace(value) {
        this.hash = value;
      },
    },
    window: { addEventListener() {} },
    navigator: {},
    fetch,
    setTimeout() {},
    clearTimeout() {},
    FormData: class extends URLSearchParams {
      constructor(form) {
        super(form.entries);
      }
    },
  });
  const run = (code) => vm.runInContext(code, context);
  run(source);
  return { run, node };
}

test("private access opens login without offering public registration", () => {
  const { run, node } = ui();
  run(
    'session = {user:null, enrollmentMode:"private"}; authMode = "register"; renderAuth()',
  );
  assert.equal(run("authMode"), "login");
  assert.doesNotMatch(
    node("#app").innerHTML,
    /data-auth="register"|name="businessName"/,
  );
  assert.match(node("#app").innerHTML, /Privater Zugang/);
});

test("operator business requests are scoped while authentication stays global", () => {
  const { run } = ui();
  run('session = {user:{role:"operator"}}; selectedBusiness = "business-a"');
  for (const path of [
    "/api/state",
    "/api/profile",
    "/api/profile/approve",
    "/api/demo/reception",
    "/api/availability?date=2026-12-10",
    "/api/callbacks/example",
    "/api/voice/transcribe",
  ]) {
    assert.equal(
      run(`businessPath(${JSON.stringify(path)})`),
      `/api/operator/businesses/business-a/${path.slice(5)}`,
    );
  }
  assert.equal(run('businessPath("/api/auth/logout")'), "/api/auth/logout");
  assert.equal(run('businessPath("/api/operator")'), "/api/operator");
  run('session.user.role = "owner"');
  assert.equal(run('businessPath("/api/state")'), "/api/state");
});

test("private business creation records verification and displays only the private invitation", async () => {
  let request;
  const { run, node } = ui(async (path, options) => {
    if (path === "/api/operator") return Response.json({ businesses: [] });
    request = { path, body: JSON.parse(options.body) };
    return Response.json({
      business: { id: "created" },
      invite: { token: "private-token", expiresAt: "2026-12-15T00:00:00Z" },
    });
  });
  run(
    'session = {user:{id:"operator",role:"operator"}, csrfToken:"fixture"}; operatorState = {businesses:[]}; renderOperator()',
  );
  const form = node("#create-business-form");
  form.entries = [
    ["businessName", "Two business pilot"],
    ["phone", "+4915112345678"],
    ["email", "owner@example.invalid"],
    ["ownerVerified", "on"],
  ];
  await form.onsubmit({ target: form, preventDefault() {} });
  assert.deepEqual(request, {
    path: "/api/operator/businesses",
    body: {
      businessName: "Two business pilot",
      phone: "+4915112345678",
      email: "owner@example.invalid",
      ownerVerified: true,
    },
  });
  assert.match(node("#modal").innerHTML, /#invite=private-token/);
  assert.match(node("#modal").innerHTML, /Nicht öffentlich teilen/);
});

test("owner acceptance consumes the invitation and removes its token from the address", async () => {
  const requests = [];
  const { run, node } = ui(async (path, options) => {
    requests.push({ path, body: options.body && JSON.parse(options.body) });
    return Response.json(
      path === "/api/session"
        ? { user: { id: "owner", role: "owner" }, csrfToken: "next" }
        : {},
    );
  });
  run(
    'location.hash = "#invite=controlled-token"; session = {user:null}; refresh = async () => {}; renderInvite()',
  );
  const form = node("#invite-form");
  form.entries = [["password", "a-new-owner-password"]];
  await form.onsubmit({ target: form, preventDefault() {} });
  assert.deepEqual(requests[0], {
    path: "/api/auth/accept-invite",
    body: { token: "controlled-token", password: "a-new-owner-password" },
  });
  assert.equal(run("location.hash"), "#overview");
  assert.equal(run("session.user.id"), "owner");
});

test("operator cards show activation, usage and uncertain delivery without inviting a blind resend", () => {
  const { run } = ui();
  const html = run(
    `operatorBusinessCard(${JSON.stringify({ id: "a", name: "A", phone: "+4915112345678", status: "setup", ownerVerified: false, usage: { calls: 2, minutes: 3.5, cost: 0.5 }, outbox: [{ id: "uncertain", state: "uncertain", detail: "Network timeout" }] })})`,
  );
  assert.match(html, /Inhaberprüfung offen|Inhaberpr.*fung offen/);
  assert.match(html, /3\.5 Minuten/);
  assert.match(html, /Keine monatliche Anrufquote/);
  assert.match(html, /Annahme unklar/);
  assert.doesNotMatch(html, /data-retry-delivery="uncertain"/);
  assert.doesNotMatch(html, /Stripe|Rechnung|Testphase/);
});

test("customer knowledge entry has no automated onboarding call offer", () => {
  assert.doesNotMatch(
    source,
    /request-interview|interview-consent|\/api\/onboarding-call/,
  );
});
