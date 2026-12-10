import pg from "pg";
import { migratePostgres } from "./migrate-postgres.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { chromium } from "playwright";
import { loadConfig } from "../src/config.mjs";
import { createApp } from "../src/server.mjs";

const failControl = process.argv.includes("--fail-control");
const evidence = resolve(
  ".audit",
  `ui-${failControl ? "failure-control" : "verification"}`,
);
await mkdir(evidence, { recursive: true });
const dataDir = await mkdtemp(join(tmpdir(), "werkannahme-ui-"));
const operatorPhone = "+4915110000000";
const operatorEmail = "operator@example.invalid";
const password = `isolated-verification-${randomBytes(18).toString("hex")}`;
const oldEnvironment = { ...process.env };
Object.assign(process.env, {
  NODE_ENV: "development",
  APP_DATA_DIR: dataDir,
  PORT: "0",
  HOST: "127.0.0.1",
  REFERENCE_ENV_PATH: join(dataDir, "no-reference-env"),
  OPERATOR_PHONE: operatorPhone,
  ADMIN_EMAIL: operatorEmail,
  OPERATOR_PASSWORD: password,
  ENABLE_VOICE_WEBHOOK: "0",
  ENABLE_WHATSAPP_WEBHOOK: "0",
  ENABLE_WHATSAPP_DELIVERY: "0",
  ENABLE_BACKUPS: "0",
  APP_PUBLIC_ORIGIN: "",
  WEBHOOK_SECRET: randomBytes(32).toString("hex"),
});
for (const name of [
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_API_KEY_SID",
  "TWILIO_API_KEY_SECRET",
  "VAPI_API_KEY",
  "ELEVENLABS_API_KEY",
  "CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
])
  delete process.env[name];

const expected = [
  "doctor",
  "private login",
  "two businesses",
  "approved facts",
  "number mapping",
  "activation",
  "forwarding record",
  "owner invitation",
  "tenant isolation",
  "demo access and WhatsApp recipient",
  "saved callback",
  "WhatsApp draft approval",
  "suspension",
  "mobile layout",
];
const report = {
  mode: "local-browser-with-disabled-provider-boundaries",
  expectedSteps: expected,
  steps: [],
  externalRequestsBlocked: [],
  passed: false,
};
let app, browser, page, postgresAdmin, postgresDatabase;
const postgresFixtureUrl = process.env.VERIFY_POSTGRES_URL;
async function step(name, work) {
  try {
    await work();
    report.steps.push({ name, status: "passed", exitCode: 0 });
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    report.steps.push({
      name,
      status: "failed",
      exitCode: 1,
      error: error.message,
    });
    throw error;
  }
}
async function responseAfter(targetPage, path, action) {
  const pending = targetPage.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path &&
      response.request().method() !== "GET",
  );
  await action();
  const response = await pending;
  const body = await response.json();
  assert.ok(
    response.ok(),
    body.error || `${path} failed with ${response.status()}`,
  );
  return body;
}
async function stateFor(targetPage) {
  const response = await targetPage.request.get("/api/state");
  assert.equal(response.status(), 200);
  return response.json();
}
async function fillProfile(targetPage, name, businessId) {
  await targetPage.locator("#example-profile").click();
  await targetPage.locator('#profile-form [name="name"]').fill(name);
  await targetPage
    .locator('#profile-form [name="services"]')
    .fill(`${name} approved plumbing services`);
  const prefix = businessId ? `/api/operator/businesses/${businessId}` : "/api";
  const savePath = `${prefix}/profile`;
  await responseAfter(targetPage, savePath, () =>
    targetPage.locator('#profile-form button[type="submit"]').click(),
  );
  await targetPage.locator("#approve-check").check();
  const approvePath = `${prefix}/profile/approve`;
  await responseAfter(targetPage, approvePath, () =>
    targetPage.locator("#approve-profile").click(),
  );
  await targetPage.locator(".profile-summary").waitFor();
}
async function acceptInvite(context, invite, ownerPassword) {
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    report.externalRequestsBlocked.push(url.origin);
    return route.abort();
  });
  const ownerPage = await context.newPage();
  await ownerPage.goto(`${origin}/#invite=${encodeURIComponent(invite.token)}`);
  await ownerPage.locator('#invite-form [name="password"]').fill(ownerPassword);
  await responseAfter(ownerPage, "/api/auth/accept-invite", () =>
    ownerPage.locator('#invite-form button[type="submit"]').click(),
  );
  await ownerPage.locator(".shell").waitFor();
  assert.equal(new URL(ownerPage.url()).hash, "#overview");
  return ownerPage;
}
let origin;
try {
  const config = loadConfig();
  assert.equal(config.deliveryEnabled, false);
  assert.equal(config.voiceEnabled, false);
  assert.equal(config.whatsappEnabled, false);
  if (postgresFixtureUrl) {
    const url = new URL(postgresFixtureUrl);
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      throw new Error(
        "Browser fixtures require an isolated local PostgreSQL server.",
      );
    postgresAdmin = new pg.Pool({ connectionString: postgresFixtureUrl });
    postgresDatabase = `ui_fixture_${randomBytes(8).toString("hex")}`;
    await postgresAdmin.query(`CREATE DATABASE "${postgresDatabase}"`);
    const source = await createApp(config);
    await source.close();
    url.pathname = `/${postgresDatabase}`;
    await migratePostgres({
      sourcePath: config.databasePath,
      connectionString: url.href,
    });
    config.databasePath = url.href;
  }
  app = await createApp(config);
  origin = await app.listen(0);
  report.origin = origin;
  report.database = postgresFixtureUrl
    ? "isolated temporary PostgreSQL database"
    : "isolated temporary SQLite database";
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
    [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ].find(existsSync);
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1280, height: 900 },
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    report.externalRequestsBlocked.push(url.origin);
    return route.abort();
  });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await step("doctor", async () => {
    const response = await page.request.get("/api/health");
    assert.equal(
      response.status(),
      failControl ? 418 : 200,
      "doctor HTTP status control",
    );
    const health = await response.json();
    assert.equal(health.ok, true);
    await page.goto(origin);
    assert.equal(await page.locator("#auth-form").count(), 0);
    assert.equal(
      await page
        .getByRole("link", { name: "Demo vereinbaren" })
        .getAttribute("href"),
      "https://calendly.com/mail-rick/30min",
    );
    const workshop = page.locator(".workshop-image");
    await workshop.scrollIntoViewIfNeeded();
    await workshop.evaluate((image) => image.decode());
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await workshop.evaluate((image) => getComputedStyle(image).animationName),
      "none",
    );
    assert.equal(
      await page
        .locator(".workshop-copy")
        .evaluate((copy) => getComputedStyle(copy).opacity),
      "1",
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const parallaxBefore = await workshop.evaluate(
      (image) => getComputedStyle(image).transform,
    );
    await page.mouse.wheel(0, 180);
    await page.waitForFunction(
      (before) =>
        getComputedStyle(document.querySelector(".workshop-image"))
          .transform !== before,
      parallaxBefore,
    );
    await page.screenshot({ path: join(evidence, "landing-workshop.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await workshop.scrollIntoViewIfNeeded();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: join(evidence, "landing-workshop-mobile.png"),
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("link", { name: "Anmelden", exact: true }).click();
    await page.locator("#auth-form").waitFor();
    assert.equal(new URL(page.url()).pathname, "/login");
    assert.equal(
      await page
        .getByRole("link", { name: "Demo vereinbaren" })
        .getAttribute("href"),
      "https://calendly.com/mail-rick/30min",
    );
    assert.equal(await page.locator(".landing-hero").count(), 0);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    await page.reload();
    await page.locator("#auth-form").waitFor();
    const image = page.locator(".login-visual > img");
    await image.evaluate((img) => img.decode());
    await page.screenshot({
      path: join(evidence, "login-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await image.isVisible(), true);
    const imageBox = await image.boundingBox();
    const formBox = await page.locator("#auth-form").boundingBox();
    assert.ok(imageBox.height >= 180 && imageBox.y < formBox.y);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: join(evidence, "login-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.equal(await page.locator('[data-auth="register"]').count(), 0);
  });
  await step("private login", async () => {
    await page.locator('#auth-form [name="email"]').fill(operatorEmail);
    await page.locator('#auth-form [name="password"]').fill(password);
    await page.locator('#auth-form button[type="submit"]').click();
    await page.locator("#create-business-form").waitFor();
    assert.equal(new URL(page.url()).pathname, "/");
  });
  const businesses = [];
  await step("two businesses", async () => {
    for (const [index, name] of [
      "North Verification",
      "South Verification",
    ].entries()) {
      await page
        .locator('#create-business-form [name="businessName"]')
        .fill(name);
      await page
        .locator('#create-business-form [name="phone"]')
        .fill(`+491511000000${index + 1}`);
      await page
        .locator('#create-business-form [name="email"]')
        .fill(`owner${index + 1}@example.invalid`);
      await page
        .locator('#create-business-form [name="ownerVerified"]')
        .setChecked(index === 0);
      const created = await responseAfter(
        page,
        "/api/operator/businesses",
        () =>
          page.locator('#create-business-form button[type="submit"]').click(),
      );
      businesses.push(created);
      await page.locator("#invite-url").waitFor();
      await page.locator("#close-modal").click();
    }
    assert.equal(await page.locator("[data-business-card]").count(), 2);
    assert.notEqual(businesses[0].business.id, businesses[1].business.id);
    const second = businesses[1].business.id;
    await page.locator(`[data-verify-owner="${second}"]`).click();
    await page
      .locator('#verify-owner-form [name="note"]')
      .fill("Controlled independent identity verification fixture");
    await responseAfter(page, `/api/operator/businesses/${second}`, () =>
      page.locator('#verify-owner-form button[type="submit"]').click(),
    );
    await page.locator("#modal").waitFor({ state: "hidden" });
  });
  const first = businesses[0].business.id;
  await step("approved facts", async () => {
    await page.locator(`[data-open-business="${first}"]`).click();
    await page.locator("#profile-form").waitFor();
    await fillProfile(page, "North Verification", first);
    await page.locator("#back-businesses").click();
    await page.locator(`[data-business-card="${first}"]`).waitFor();
  });
  await step("number mapping", async () => {
    const card = page.locator(`[data-business-card="${first}"]`);
    await card.locator("summary").first().click();
    await card
      .locator('[name="providerNumberId"]')
      .fill("fictional-number-north");
    await card.locator('[name="number"]').fill("+493055501010");
    await responseAfter(page, `/api/operator/businesses/${first}/number`, () =>
      card
        .locator(".operator-number")
        .first()
        .locator('form button[type="submit"]')
        .click(),
    );
  });
  await step("activation", async () => {
    await page
      .locator(`[data-business="${first}"][data-lifecycle="active"]`)
      .click();
    await page
      .locator('#lifecycle-form [name="note"]')
      .fill("Controlled local contract acceptance fixture");
    await responseAfter(page, `/api/operator/businesses/${first}`, () =>
      page.locator('#lifecycle-form button[type="submit"]').click(),
    );
    await page.locator("#modal").waitFor({ state: "hidden" });
    await page.screenshot({
      path: join(evidence, "operator.png"),
      fullPage: true,
    });
  });
  await step("forwarding record", async () => {
    await page.locator(`[data-open-business="${first}"]`).click();
    await page.locator('a[href="#forwarding"]').first().click();
    await page
      .locator('#forwarding-record-form [name="previousSettings"]')
      .fill("Synthetic carrier settings fixture. No real forwarding changed.");
    await page
      .locator('#forwarding-record-form [name="instructions"]')
      .fill(
        "Customer-specific carrier acceptance and rollback remain pending.",
      );
    await responseAfter(
      page,
      `/api/operator/businesses/${first}/forwarding`,
      () =>
        page.locator('#forwarding-record-form button[type="submit"]').click(),
    );
    const saved = await page.request.get(
      `/api/operator/businesses/${first}/state`,
    );
    const body = await saved.json();
    assert.match(
      body.forwarding.checks.previousSettings,
      /Synthetic carrier settings/,
    );
    assert.equal(body.forwarding.checks.acceptanceAt, null);
    assert.equal(body.forwarding.checks.rollbackAt, null);
    await page.locator("#back-businesses").click();
    await page.locator(`[data-business-card="${first}"]`).waitFor();
  });
  let ownerOne, ownerTwo;
  await step("owner invitation", async () => {
    ownerOne = await acceptInvite(
      await browser.newContext({
        baseURL: origin,
        viewport: { width: 1280, height: 900 },
      }),
      businesses[0].invite,
      `${password}-owner-one`,
    );
    ownerTwo = await acceptInvite(
      await browser.newContext({
        baseURL: origin,
        viewport: { width: 1280, height: 900 },
      }),
      businesses[1].invite,
      `${password}-owner-two`,
    );
    await responseAfter(ownerOne, "/api/auth/logout", () =>
      ownerOne.locator("#logout").click(),
    );
    await ownerOne.goto(`${origin}/login`);
    await ownerOne
      .locator('#auth-form [name="email"]')
      .fill("OWNER1@EXAMPLE.INVALID");
    await ownerOne
      .locator('#auth-form [name="password"]')
      .fill(`${password}-owner-one`);
    await ownerOne.locator('#auth-form button[type="submit"]').click();
    await ownerOne.locator(".shell").waitFor();
    assert.equal(await ownerOne.locator("#create-business-form").count(), 0);
    assert.equal(await ownerOne.locator("#back-businesses").count(), 0);
  });
  await step("tenant isolation", async () => {
    const north = await stateFor(ownerOne);
    const south = await stateFor(ownerTwo);
    assert.equal(north.business.id, first);
    assert.notEqual(north.business.id, south.business.id);
    assert.equal(north.profile.approved.name, "North Verification");
    assert.equal(south.profile.approved, null);
    const forbidden = await ownerTwo.request.get(
      `/api/operator/businesses/${first}/state`,
    );
    assert.equal(forbidden.status(), 403);
  });
  await step("demo access and WhatsApp recipient", async () => {
    for (const destination of [
      "overview",
      "calls",
      "calendar",
      "profile",
      "whatsapp",
      "forwarding",
      "settings",
    ]) {
      await ownerOne.goto(`${origin}/#${destination}`);
      await ownerOne.locator(".topbar [data-reception]").waitFor();
      assert.equal(
        await ownerOne.locator(".topbar [data-reception]").innerText(),
        "Demo-Anruf",
      );
    }
    await ownerOne.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      };
    });
    await ownerOne.locator(".topbar [data-reception]").click();
    await ownerOne.locator('#demo-voice-status[data-state="error"]').waitFor();
    assert.match(
      await ownerOne.locator("#demo-voice-status").innerText(),
      /Mikrofon/,
    );
    await ownerOne.screenshot({
      path: join(evidence, "owner-browser-demo-permission.png"),
    });
    await ownerOne.locator("#close-modal").click();
    await ownerOne.evaluate(() => {
      const originalFetch = window.fetch.bind(window);
      const OriginalSocket = window.WebSocket;
      const originalMicrophone = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      const fixture = (window.voiceFixture = {
        sentFrames: 0,
        nonzeroFrames: 0,
        ended: 0,
        receivedBytes: 0,
      });
      window.fetch = async (url, options) => {
        if (String(url).endsWith("/api/demo/voice"))
          return Response.json({
            id: "local-audio-fixture",
            websocketUrl: "wss://api.vapi.ai/fixture",
            sampleRate: 16000,
            maxDurationSeconds: 60,
          });
        if (String(url).endsWith("/api/demo/voice/end")) {
          fixture.ended++;
          return Response.json({ ok: true });
        }
        return originalFetch(url, options);
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext({ sampleRate: 16000 });
        await context.resume();
        const destination = context.createMediaStreamDestination();
        const oscillator = context.createOscillator();
        oscillator.connect(destination);
        oscillator.start();
        fixture.context = context;
        fixture.stream = destination.stream;
        return destination.stream;
      };
      window.WebSocket = class {
        static OPEN = 1;
        readyState = 0;
        bufferedAmount = 0;
        constructor() {
          fixture.socket = this;
          setTimeout(() => {
            this.readyState = 1;
            this.onopen();
            const pcm = new Int16Array(3200);
            for (let i = 0; i < pcm.length; i++)
              pcm[i] = Math.sin((i * 440 * 2 * Math.PI) / 16000) * 1500;
            fixture.receivedBytes += pcm.byteLength;
            this.onmessage({ data: pcm.buffer });
          }, 50);
        }
        send(data) {
          if (data instanceof ArrayBuffer) {
            fixture.sentFrames++;
            if (new Int16Array(data).some((sample) => sample !== 0))
              fixture.nonzeroFrames++;
          }
        }
        close() {
          this.readyState = 3;
        }
      };
      fixture.restore = async () => {
        window.fetch = originalFetch;
        window.WebSocket = OriginalSocket;
        navigator.mediaDevices.getUserMedia = originalMicrophone;
        await fixture.context.close();
      };
    });
    await ownerOne.locator(".topbar [data-reception]").click();
    await ownerOne.locator('#demo-voice-status[data-state="active"]').waitFor();
    await ownerOne.waitForFunction(() => window.voiceFixture.nonzeroFrames > 0);
    await ownerOne.screenshot({
      path: join(evidence, "owner-browser-demo-active.png"),
    });
    await ownerOne.locator("#demo-voice-end").click();
    await ownerOne.locator('#demo-voice-status[data-state="ended"]').waitFor();
    const audio = await ownerOne.evaluate(async () => {
      const f = window.voiceFixture;
      const result = {
        sentAudio: f.nonzeroFrames > 0,
        receivedAudio: f.receivedBytes > 0,
        microphoneReleased: f.stream
          .getTracks()
          .every((track) => track.readyState === "ended"),
        socketClosed: f.socket.readyState === 3,
        endedSessions: f.ended,
      };
      await f.restore();
      return result;
    });
    assert.deepEqual(audio, {
      sentAudio: true,
      receivedAudio: true,
      microphoneReleased: true,
      socketClosed: true,
      endedSessions: 1,
    });
    report.browserVoice = {
      mode: "synthetic microphone and local transport fixture; no live AI conversation",
      ...audio,
    };
    await ownerOne.locator("#close-modal").click();
    await ownerOne.goto(`${origin}/#whatsapp`);
    assert.equal(
      await ownerOne
        .locator('#whatsapp-recipient-form [name="phone"]')
        .inputValue(),
      "+4915110000001",
    );
    await ownerOne
      .locator('#whatsapp-recipient-form [name="phone"]')
      .fill("+4915110000088");
    await responseAfter(ownerOne, "/api/whatsapp/recipient", () =>
      ownerOne
        .locator('#whatsapp-recipient-form button[type="submit"]')
        .click(),
    );
    await ownerOne
      .locator("#whatsapp-recipient-status")
      .filter({ hasText: "Empfängernummer gespeichert" })
      .waitFor();
    await ownerOne.reload();
    assert.equal(
      await ownerOne
        .locator('#whatsapp-recipient-form [name="phone"]')
        .inputValue(),
      "+4915110000088",
    );
    const saved = await stateFor(ownerOne);
    assert.equal(saved.whatsapp.recipient, "+4915110000088");
    assert.equal(saved.business.phone, "+4915110000001");
    assert.equal(saved.whatsapp.linked, false);
    assert.equal(saved.whatsapp.deliveryEnabled, false);
    assert.equal(
      (await stateFor(ownerTwo)).whatsapp.recipient,
      "+4915110000002",
    );
    await responseAfter(ownerOne, "/api/whatsapp/link", () =>
      ownerOne.locator("#link-whatsapp").click(),
    );
    await ownerOne.locator("#link-result .copy-code").waitFor();
    assert.match(
      await ownerOne.locator("#link-result").innerText(),
      /Verbinden [a-f0-9]{32}/,
    );
    await ownerOne.screenshot({
      path: join(evidence, "owner-whatsapp-setup.png"),
      fullPage: true,
    });
    await ownerOne.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await ownerOne.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await ownerOne.setViewportSize({ width: 1280, height: 900 });
    await ownerOne.goto(`${origin}/#overview`);
  });
  await step("saved callback", async () => {
    await ownerOne.locator("[data-reception]").first().click();
    await ownerOne.locator("#modal details summary").click();
    await ownerOne.locator("#demo-text-simulation").click();
    await ownerOne
      .locator('#reception-form [name="callerName"]')
      .fill("Controlled caller");
    await ownerOne
      .locator('#reception-form [name="callerPhone"]')
      .fill("+4915110000099");
    await ownerOne
      .locator('#reception-form [name="question"]')
      .fill("Welche Leistungen bieten Sie an? Ich brauche einen Rückruf.");
    const date = new Date(Date.now() + 7 * 86400000);
    while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
    await ownerOne
      .locator("#reception-date")
      .fill(date.toISOString().slice(0, 10));
    await ownerOne.locator("#availability .slot").first().click();
    await responseAfter(ownerOne, "/api/demo/reception", () =>
      ownerOne.locator('#reception-form button[type="submit"]').click(),
    );
    await ownerOne.locator("#finish-reception").waitFor();
    assert.match(
      await ownerOne.locator("#reception-result").innerText(),
      /Gespeicherte Zusammenfassung/,
    );
    assert.match(
      await ownerOne.locator("#reception-result").innerText(),
      /Diese Demo versendet nichts/,
    );
    await ownerOne.locator("#finish-reception").click();
    const saved = await stateFor(ownerOne);
    assert.equal(saved.calls.length, 1);
    assert.equal(saved.callbacks.length, 1);
    assert.equal(saved.callbacks[0].status, "requested");
    assert.equal((await stateFor(ownerTwo)).calls.length, 0);
    await ownerOne.goto(`${origin}/#calendar`);
    for (
      let week = 0;
      week < 3 &&
      !(await ownerOne
        .locator(`[data-date="${date.toISOString().slice(0, 10)}"]`)
        .count());
      week++
    )
      await ownerOne.locator("#next-week").click();
    await ownerOne
      .locator(`[data-date="${date.toISOString().slice(0, 10)}"]`)
      .click();
    await ownerOne.locator("[data-confirm]").first().click();
    await responseAfter(
      ownerOne,
      `/api/callbacks/${saved.callbacks[0].id}`,
      () => ownerOne.locator("#apply-callback").click(),
    );
    assert.equal((await stateFor(ownerOne)).callbacks[0].status, "confirmed");
  });
  await step("WhatsApp draft approval", async () => {
    await ownerOne.goto(`${origin}/#whatsapp`);
    const send = async (text) => {
      await ownerOne.locator('#whatsapp-form [name="text"]').fill(text);
      await responseAfter(ownerOne, "/api/demo/whatsapp", () =>
        ownerOne.locator('#whatsapp-form button[type="submit"]').click(),
      );
      await ownerOne.locator('#whatsapp-form button[type="submit"]').waitFor();
    };
    await send("Profil: Leistungen = North updated owner services");
    const draft = await stateFor(ownerOne);
    assert.notEqual(
      draft.profile.draft.services,
      draft.profile.approved.services,
    );
    await send(`Freigeben ${draft.profile.version}`);
    assert.equal(
      (await stateFor(ownerOne)).profile.approved.services,
      "North updated owner services",
    );
    assert.equal((await stateFor(ownerTwo)).profile.approved, null);
    await ownerOne.screenshot({
      path: join(evidence, "owner-whatsapp-simulator.png"),
      fullPage: true,
    });
  });
  await step("suspension", async () => {
    await page
      .locator(`[data-business="${first}"][data-lifecycle="suspended"]`)
      .click();
    await page
      .locator('#lifecycle-form [name="note"]')
      .fill("Controlled suspension fixture");
    await responseAfter(page, `/api/operator/businesses/${first}`, () =>
      page.locator('#lifecycle-form button[type="submit"]').click(),
    );
    assert.equal((await stateFor(ownerOne)).service.status, "suspended");
  });
  await step("mobile layout", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: join(evidence, "operator-mobile.png"),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
      "operator mobile overflow",
    );
    assert.deepEqual(errors, [], "browser script errors");
    assert.deepEqual(
      report.externalRequestsBlocked,
      [],
      "unexpected external browser traffic",
    );
  });
  assert.deepEqual(
    report.steps.map((item) => item.name),
    expected,
    "all mapped steps ran",
  );
  report.passed = true;
} catch (error) {
  report.error = error.message;
  if (page && !page.isClosed())
    await page
      .screenshot({ path: join(evidence, "failure.png"), fullPage: true })
      .catch(() => {});
  process.exitCode = 1;
  process.stderr.write(`UI verification failed: ${error.message}\n`);
} finally {
  await browser?.close();
  await app?.close();
  if (postgresDatabase)
    await postgresAdmin.query(
      `DROP DATABASE "${postgresDatabase}" WITH (FORCE)`,
    );
  await postgresAdmin?.end();
  await rm(dataDir, { recursive: true, force: true });
  for (const name of Object.keys(process.env))
    if (!(name in oldEnvironment)) delete process.env[name];
  Object.assign(process.env, oldEnvironment);
  report.completedSteps = report.steps.length;
  report.expectedCount = expected.length;
  report.cleanedUp = !existsSync(dataDir);
  await writeFile(
    join(evidence, "result.json"),
    JSON.stringify(report, null, 2),
  );
  process.stdout.write(`Evidence: ${evidence}\n`);
}
