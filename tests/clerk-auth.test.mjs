import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { createApp } from "../src/server.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "origin-fixture", use: "sig", alg: "RS256" };
function token(origin, email = "admin@example.invalid") {
  const timestamp = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${encode({ alg: "RS256", typ: "JWT", cat: "cl_B7d4PD111AAA", kid: jwk.kid })}.${encode({
    sub: email, iss: "https://fixture.clerk.accounts.dev", azp: origin,
    iat: timestamp, nbf: timestamp - 1, exp: timestamp + 60,
  })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}

test("Clerk accepts local development sessions with a public tunnel and restricts production", async (t) => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  t.after(() => {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  });
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(typeof input === "string" ? input : input.url || input);
    if (url.hostname !== "api.clerk.com") {
      assert.equal(url.hostname, "127.0.0.1", "fixture must never contact another service");
      return realFetch(input, options);
    }
    if (url.pathname === "/v1/jwks") return Response.json({ keys: [jwk] });
    assert.ok(url.pathname.startsWith("/v1/users/"));
    const email = decodeURIComponent(url.pathname.slice("/v1/users/".length));
    return Response.json({ object: "user", id: email, primary_email_address_id: "email-fixture", email_addresses: [
      { object: "email_address", id: "email-fixture", email_address: email, linked_to: [], verification: { status: "verified" } },
    ] });
  });
  for (const production of [false, true]) {
    const publicOrigin = "https://app.example.invalid";
    const app = (await createApp({ databasePath: ":memory:", port: 0, credentials: {},
      webhookSecret: "fixture-project-secret", publicOrigin, production,
      privateEnrollment: true, operatorPhone: "+4915000000001",
      operatorPassword: "fixture-operator-password", adminEmail: "admin@example.invalid",
      clerkSecretKey: "sk_test_origin_fixture", deliveryEnabled: false,
    }));
    const origin = await app.listen();
    try {
      const sessionFor = async (party, email) => {
        const response = await fetch(`${origin}/api/session`, { headers: { Authorization: `Bearer ${token(party, email)}` } });
        assert.equal(response.status, 200, await response.clone().text());
        return response.json();
      };
      assert.equal((await sessionFor(publicOrigin)).user?.role, "operator");
      for (const party of [origin, origin.replace("127.0.0.1", "localhost")]) {
        const session = await sessionFor(party);
        assert.equal(session.user?.role || null, production ? null : "operator", `${production ? "production" : "development"} session from ${party}`);
      }
      assert.equal((await sessionFor("https://untrusted.example.invalid")).user, null);
      assert.equal((await sessionFor(publicOrigin, "other@example.invalid")).user, null);
    } finally { await app.close(); }
  }
});

test("website allowlist gates verified Clerk emails, HTML navigation and business APIs", async (t) => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  t.after(() => {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  });
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(typeof input === "string" ? input : input.url || input);
    if (url.hostname !== "api.clerk.com") {
      assert.equal(url.hostname, "127.0.0.1");
      return realFetch(input, options);
    }
    if (url.pathname === "/v1/jwks") return Response.json({ keys: [jwk] });
    const email = decodeURIComponent(url.pathname.slice("/v1/users/".length));
    return Response.json({ object: "user", id: email, primary_email_address_id: "email-fixture", email_addresses: [
      { object: "email_address", id: "email-fixture", email_address: email, linked_to: [],
        verification: { status: email.startsWith("unverified") ? "unverified" : "verified" } },
    ] });
  });
  const app = await createApp({ databasePath: ":memory:", port: 0, credentials: {}, publicOrigin: "",
    privateEnrollment: true, operatorPhone: "+4915000000001", operatorPassword: "fixture-operator-password",
    adminEmail: "admin@example.invalid", clerkSecretKey: "sk_test_origin_fixture", deliveryEnabled: false,
  });
  const origin = await app.listen();
  t.after(() => app.close());
  const adminToken = token(origin);
  const visitorToken = token(origin, "visitor@example.invalid");
  const request = (path, jwt, method = "GET", body) => fetch(origin + path, {
    method, redirect: "manual",
    headers: { ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  for (const path of ["/", "/index.html", "/impressum", "/datenschutz/", "/hero-options", "/logo-options.html", "/missing", "/sitemap.xml"]) {
    const response = await request(path);
    assert.equal(response.status, 303, path);
    assert.equal(response.headers.get("location"), "/login");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await response.text(), /Ein Anruf kommt|operator-main/);
  }
  for (const path of ["/login", "/admin", "/Admin", "/accept-invitation"]) {
    assert.equal((await request(path)).status, 200, path);
  }
  assert.equal((await request("/", visitorToken)).status, 303);
  assert.equal((await request("/api/operator/website-access", visitorToken)).status, 401);
  assert.equal((await request("/api/operator/website-access", adminToken, "POST", { email: "broken" })).status, 400);
  let response = await request("/api/operator/website-access", adminToken, "POST", { email: " Visitor@Example.Invalid " });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).emails.map(entry => entry.email), ["visitor@example.invalid"]);
  response = await request("/api/operator/website-access", adminToken, "POST", { email: "visitor@example.invalid" });
  assert.equal((await response.json()).emails.length, 1, "approval is idempotent");
  assert.equal((await (await request("/api/session", visitorToken)).json()).user.role, "visitor");
  assert.match(await (await request("/", visitorToken)).text(), /Ein Anruf kommt/);
  response = await fetch(origin + "/", { headers: { Cookie: `__session=${visitorToken}` }, redirect: "manual" });
  assert.equal(response.status, 200, "document navigation verifies the Clerk cookie");
  for (const path of ["/api/state", "/api/operator", "/api/operator/website-access", "/api/export"]) {
    assert.equal((await request(path, visitorToken)).status, 403, path);
  }
  assert.equal((await request("/api/operator/website-access", visitorToken, "DELETE", { email: "visitor@example.invalid" })).status, 403);
  await request("/api/operator/website-access", adminToken, "POST", { email: "unverified@example.invalid" });
  assert.equal((await request("/", token(origin, "unverified@example.invalid"))).status, 303);
  response = await request("/api/operator/website-access", adminToken, "DELETE", { email: "visitor@example.invalid" });
  assert.equal(response.status, 200);
  assert.equal((await request("/", visitorToken)).status, 303, "existing token loses access immediately");
  assert.equal((await (await request("/api/session", visitorToken)).json()).user, null);
  assert.equal((await request("/", adminToken)).status, 200, "operator does not need an allowlist entry");
});
