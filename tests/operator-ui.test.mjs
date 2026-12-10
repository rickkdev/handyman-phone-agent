import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = ["ui.js", "landing.js", "app.js"].map((name) => readFileSync(
  new URL(`../public/${name}`, import.meta.url), "utf8",
).replace(/^import .*;\r?$/gm, "").replace(/^export /gm, "")).join("\n")
  .replace(/^init\(\);\r?$/m, "");

function ui(fetch = async () => Response.json({}), location = {}) {
  const nodes = new Map();
  let createdNodes = 0;
  const node = (selector) => {
    if (!nodes.has(selector))
      nodes.set(selector, {
        classList: { add() {}, remove() {} },
        scrollIntoView() {},
        setAttribute(name, value) { this[name] = value; },
        closest: (parent) => node(`${selector} ${parent}`),
        before() {},
        children: [],
        isConnected: true,
        append(...children) { this.children.push(...children); },
        prepend(...children) { this.children.unshift(...children); },
        replaceChildren(...children) { this.children = children; },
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
      createElement: () => node(`created-${createdNodes++}`),
    },
    location: {
      hash: "#overview",
      origin: "http://127.0.0.1",
      pathname: "/",
      search: "",
      ...location,
      replace(value) {
        this.replaced = value;
        this.hash = value;
      },
    },
    history: {
      replaceState(_state, _unused, value) {
        const url = new URL(value, "http://127.0.0.1");
        context.location.pathname = url.pathname;
        context.location.hash = url.hash;
      },
    },
    window: { addEventListener(type, handler) { this[`on${type}`] = handler; } },
    URL,
    navigator: {},
    URLSearchParams,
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

test("signed-out visitors see login instead of the landing content", () => {
  const { run, node } = ui(undefined, { hash: "" });
  run('session = {user:null, enrollmentMode:"private"}; renderAuth()');
  assert.match(node("#app").innerHTML, /id="auth-form"/);
  assert.doesNotMatch(node("#app").innerHTML, /Ein Anruf kommt/);
  assert.equal(run("location.pathname"), "/login");
});

test("private access opens login without offering public registration", () => {
  const { run, node } = ui(undefined, { pathname: "/login", hash: "" });
  run(
    'session = {user:null, enrollmentMode:"private"}; authMode = "register"; renderAuth()',
  );
  assert.equal(run("authMode"), "login");
  assert.doesNotMatch(
    node("#app").innerHTML,
    /data-auth="register"|name="businessName"/,
  );
  assert.match(node("#app").innerHTML, /Privater Zugang/);
  assert.match(node("#app").innerHTML, /name="email" type="email"/);
  assert.doesNotMatch(node("#app").innerHTML, /name="phone"/);
  assert.match(node("#app").innerHTML, /Willkommen zurück/);
  assert.match(node("#app").innerHTML, /login-workshop.png/);
  assert.match(node("#app").innerHTML, /Noch kein Kunde/);
  assert.match(node("#app").innerHTML, /href="https:\/\/calendly\.com\/mail-rick\/30min"[^>]*>Demo vereinbaren/);
  assert.doesNotMatch(node("#app").innerHTML, /landing-hero|landing-footer/);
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
    if (path === "/api/operator/website-access") return Response.json({ emails: [] });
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

test("Clerk invitation takes priority over an existing operator session", async () => {
  const { run, node } = ui(async (path) => Response.json(
    path === "/api/session" ? { user: { id: "operator", role: "operator" } } : {},
  ), { search: "?__clerk_ticket=fixture-invite&__clerk_status=sign_up" });
  run('clerk = {isSignedIn:true}; refresh = async () => { document.querySelector("#app").innerHTML = "operator dashboard"; }');
  await run("init()");
  assert.match(node("#app").innerHTML, /Einladung annehmen/);
  assert.match(node("#clerk-invite-content").innerHTML, /Anderes Konto verwenden/);
  assert.doesNotMatch(node("#app").innerHTML + node("#clerk-invite-content").innerHTML, /operator dashboard|Zum eigenen Betrieb/);
  assert.equal(run("location.search"), "?__clerk_ticket=fixture-invite&__clerk_status=sign_up");
});

test("signed-out Clerk invitation mounts enrollment once and keeps the ticket when switching accounts", async () => {
  const { run, node } = ui(async () => Response.json({ user: null }), {
    pathname: "/accept-invitation", search: "?__clerk_ticket=fixture-invite",
  });
  run('globalThis.mounts = []; clerk = {isSignedIn:true, signOut: async () => { clerk.isSignedIn = false; }, mountSignUp: (node, options) => mounts.push(options)}');
  await run("init()");
  await node("#clerk-invite-sign-out").onclick();
  await run("init()");
  assert.equal(run("mounts.length"), 1);
  assert.deepEqual(JSON.parse(run("JSON.stringify(mounts[0])")), {
    forceRedirectUrl: "http://127.0.0.1/", signInForceRedirectUrl: "http://127.0.0.1/",
  });
  assert.equal(run("location.search"), "?__clerk_ticket=fixture-invite");
  assert.match(node("#clerk-invite-content").innerHTML, /clerk-invitation/);
});

test("existing owner explicitly continues from the invitation to their own business", async () => {
  const { run, node } = ui(async (path) => Response.json(
    path === "/api/session" ? { user: { id: "owner", role: "owner" } } : {},
  ), { pathname: "/accept-invitation", search: "?__clerk_ticket=fixture-invite" });
  run('clerk = {isSignedIn:true}; refresh = async () => { throw Error("must not open automatically"); }');
  await run("init()");
  assert.match(node("#clerk-invite-content").innerHTML, /Zum eigenen Betrieb/);
  assert.equal(run("location.replaced"), undefined);
  node("#clerk-invite-continue").onclick();
  assert.equal(run("location.replaced"), "/");
});

test("invitation page without a ticket explains that a valid link is needed", async () => {
  const { run, node } = ui(async () => Response.json({ user: null }), {
    pathname: "/accept-invitation",
  });
  run('clerk = {isSignedIn:false, mountSignUp: () => {throw Error("missing invitation");}}');
  await run("init()");
  assert.match(node("#clerk-invite-content").innerHTML, /Einladungslink fehlt/);
  assert.doesNotMatch(node("#clerk-invite-content").innerHTML, /clerk-invitation/);
});

test("Clerk invitation continues pending session tasks after the ticket is consumed", async () => {
  const { run, node } = ui(async () => Response.json({ user: null }), {
    pathname: "/accept-invitation", search: "?__clerk_status=sign_up",
    hash: "#/tasks/choose-organization",
  });
  run('globalThis.mounts = []; clerk = {isSignedIn:false, session:{status:"pending",currentTask:{key:"choose-organization"}}, mountSignUp: (node, options) => mounts.push(options)}');
  await run("init()");
  await run("renderSession()");
  assert.equal(run("mounts.length"), 1);
  assert.match(node("#clerk-invite-content").innerHTML, /clerk-invitation/);
  assert.doesNotMatch(node("#clerk-invite-content").innerHTML, /Einladungslink fehlt/);
});

test("consuming the Clerk invitation ticket keeps mounted enrollment during pending tasks", async () => {
  const { run, node } = ui(async () => Response.json({ user: null }), {
    pathname: "/accept-invitation", search: "?__clerk_ticket=fixture-invite",
  });
  run('globalThis.mounts = []; clerk = {isSignedIn:false, mountSignUp: (node, options) => mounts.push(options)}');
  await run("init()");
  run('location.search = "?__clerk_status=sign_up"; clerk.session = {status:"pending",currentTask:{key:"choose-organization"}}');
  await run("renderSession()");
  assert.equal(run("mounts.length"), 1);
  assert.match(node("#clerk-invite-content").innerHTML, /clerk-invitation/);
});

test("Clerk verification routes mount sign-in after a page reload", async () => {
  const { run } = ui(async () => Response.json({ user: null }), {
    hash: "#/sign-in/verify-email-address",
  });
  run('globalThis.mounts = []; clerk = {isSignedIn:false, mountSignIn: (element) => mounts.push(element)}');
  await run("init()");
  await run("renderSession()");
  assert.equal(run("mounts.length"), 1);
});

test("admin sign-in returns to admin and keeps verification on the admin route", async () => {
  const { run } = ui(async () => Response.json({ user: null }), { pathname: "/admin", hash: "" });
  run('globalThis.mounts = []; clerk = {isSignedIn:false, mountSignIn: (element, options) => mounts.push({element, options})}');
  await run("init()");
  assert.equal(run("mounts[0].options?.forceRedirectUrl"), "http://127.0.0.1/admin");
  run('location.hash = "#/verify-email-address"; window.onhashchange()');
  assert.equal(run("location.pathname"), "/admin");
  assert.equal(run("mounts.length"), 1);
});

test("admin verification opens the operator dashboard only for an operator", async () => {
  for (const role of ["operator", "owner"]) {
    const { run, node } = ui(async () => Response.json({ businesses: [] }), {
      pathname: "/admin", hash: "#/verify-email-address",
    });
    run(`session = {user:{id:"fixture",role:${JSON.stringify(role)}}}; clerk = {isSignedIn:true}`);
    await run("renderSession()");
    assert.equal(run("location.pathname"), "/admin");
    if (role === "operator") assert.match(node("#app").innerHTML, /id="create-business-form"/);
    else {
      assert.match(node("#clerk-admin-sign-in").innerHTML, /keinen Betreiberzugang/);
      assert.doesNotMatch(node("#app").innerHTML, /id="create-business-form"/);
      run('location.hash = "#overview"; window.onhashchange()');
      assert.match(node("#clerk-admin-sign-in").innerHTML, /keinen Betreiberzugang/);
    }
  }
});

for (const pathname of ["/", "/login", "/admin"]) {
  test(`Clerk sign-in at ${pathname} survives verification updates without remounting`, async () => {
    const { run } = ui(async () => Response.json({ user: null }), { pathname, hash: "#auth" });
    run('globalThis.mounts = []; clerk = {isSignedIn:false, mountSignIn: (element) => mounts.push(element)}');
    await run("init()");
    await run("renderSession()");
    run('location.hash = "#/verify-email-address"');
    await run("renderSession()");
    assert.equal(run("mounts.length"), 1, "one mounted sign-in must survive repeated verification updates");
    run('mounts[0].isConnected = false; location.hash = "#auth"');
    await run("renderSession()");
    assert.equal(run("mounts.length"), 2, "returning to sign-in mounts a replacement for removed content");
  });

  test(`Clerk sign-in at ${pathname} updates when switching accounts`, async () => {
    const { run, node } = ui(async () => Response.json({ user: null }), { pathname, hash: "#auth" });
    run('globalThis.mounts = []; clerk = {isSignedIn:true, signOut: async () => {clerk.isSignedIn = false;}, mountSignIn: (element) => mounts.push(element)}');
    await run("init()");
    await node(pathname === "/admin" ? "#clerk-admin-sign-out" : "#clerk-sign-out").onclick();
    await run("renderSession()");
    assert.equal(run("mounts.length"), 1);
  });
}


test("legacy login links open the dedicated login route", () => {
  const { run, node } = ui(undefined, { hash: "#auth" });
  run('session = {user:null, enrollmentMode:"private"}; renderAuth()');
  assert.equal(run("location.pathname"), "/login");
  assert.equal(run("location.hash"), "");
  assert.match(node("#app").innerHTML, /id="auth-form"/);
  assert.doesNotMatch(node("#app").innerHTML, /landing-hero/);
});


test("an authenticated login visit opens the dashboard with a matching route", async () => {
  const { run } = ui(undefined, { pathname: "/login", hash: "#/verify-email-address" });
  run('session = {user:{role:"owner"}}; globalThis.refreshedPage = null; refresh = async () => { refreshedPage = page; }');
  await run("renderSession()");
  assert.equal(run("location.pathname"), "/");
  assert.equal(run("location.hash"), "#overview");
  assert.equal(run("refreshedPage"), "overview");
});


test("customer Clerk login shows only its sign-in without operator access", () => {
  const { run, node } = ui(undefined, { pathname: "/login", hash: "" });
  run('session = {user:null}; clerk = {isSignedIn:false, mountSignIn: () => {}}; renderAuth()');
  const children = node(".auth-box").children;
  assert.equal(children.length, 1);
  assert.equal(children[0].id, "clerk-sign-in");
});

test("landing visits initialize authentication and redirect signed-out visitors", async () => {
  const requests = [];
  const { run } = ui(async path => {
    requests.push(path);
    return Response.json({ user: null });
  }, { hash: "" });
  await run("init()");
  assert.deepEqual(requests, ["/api/auth/config", "/api/session"]);
  assert.equal(run("location.replaced"), "/login");
});

test("approved visitors keep the landing content and its FAQ anchor", async () => {
  const { run, node } = ui(undefined, { hash: "#fragen" });
  node("#app").innerHTML = "server-rendered landing";
  await run('session = { user: { role: "visitor" } }; renderSession()');
  assert.equal(node("#app").innerHTML, "server-rendered landing");
  await run('window.onhashchange()');
  assert.equal(node("#app").innerHTML, "server-rendered landing");
});
