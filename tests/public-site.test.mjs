import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { createApp } from "../src/server.mjs";

async function site(t, publicOrigin = "https://buerohelfer.ai") {
  const app = createApp({ databasePath: ":memory:", port: 0, credentials: {}, publicOrigin,
    adminEmail: "operator@example.invalid", operatorPhone: "+4915110000000", operatorPassword: "fixture-public-site-password",
    privateEnrollment: true, enforceLifecycle: true, voiceEnabled: false, deliveryEnabled: false });
  const origin = await app.listen();
  t.after(() => app.close());
  return (path, options) => fetch(origin + path, options);
}

function checkMetadata(html, path, origin = "https://buerohelfer.ai") {
  assert.match(html, /<html lang="de">/);
  assert.match(html, /<title>[^<]*buerohelfer\.ai[^<]*<\/title>/);
  assert.ok(html.includes(`<link rel="canonical" href="${origin}${path}"`));
  assert.ok(html.includes(`<meta property="og:url" content="${origin}${path}"`));
  assert.ok(html.includes(`content="${origin}/social-preview.png"`));
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  for (const legal of ["impressum", "datenschutz", "agb"]) assert.ok(html.includes(`href="/${legal}"`));
  assert.doesNotMatch(html, /<!-- page-|wird geladen/);
}

test("public documents expose actual content and share metadata without executing JavaScript", async (t) => {
  const get = await site(t);
  for (const [path, heading] of [["/", "Ein Anruf kommt"], ["/impressum", "Impressum"], ["/datenschutz", "Datenschutzerklärung"], ["/agb", "Allgemeine Geschäftsbedingungen"]]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-robots-tag"), null);
    assert.match(response.headers.get("content-type"), /^text\/html/);
    const html = await response.text();
    checkMetadata(html, path);
    assert.ok(html.includes(heading));
    if (path !== "/") assert.doesNotMatch(html, /src="\/app.js"/);
  }
  const imprint = await (await get("/impressum")).text();
  for (const fact of ["LunikLabs GmbH", "Neuer Wall 10", "20354 Hamburg", "Marcel Kuhs", "HRB 172474", "DE352562291", "§ 5 DDG", "info@luniklabs.com"]) assert.ok(imprint.includes(fact));
  assert.doesNotMatch(imprint, /§ 5 TMG|ec.europa.eu\/consumers\/odr/);
  const home = await (await get("/")).text();
  const schema = JSON.parse(home.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(schema["@graph"][0].name, "LunikLabs GmbH");
  assert.equal(schema["@graph"][1].url, "https://buerohelfer.ai");
});

test("canonical and crawl files use configured origin and exclude private pages", async (t) => {
  const origin = "https://preview.example.test";
  const get = await site(t, origin);
  checkMetadata(await (await get("/datenschutz", { headers: { Host: "attacker.example" } })).text(), "/datenschutz", origin);
  const xml = await (await get("/sitemap.xml")).text();
  assert.equal((xml.match(/<loc>/g) || []).length, 4);
  assert.ok(xml.includes(`<loc>${origin}/impressum</loc>`));
  assert.doesNotMatch(xml, /login|admin|hero-options|accept-invitation/);
  const robots = await get("/robots.txt");
  assert.match(robots.headers.get("content-type"), /^text\/plain/);
  assert.ok((await robots.text()).includes(`Sitemap: ${origin}/sitemap.xml`));
  for (const path of ["/login", "/admin", "/accept-invitation", "/hero-options", "/logo-options.html", "/api/health"]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow", path);
  }
  assert.equal((await get("/impressum/", { redirect: "manual" })).headers.get("location"), "/impressum");
  assert.equal((await get("/index.html", { redirect: "manual" })).headers.get("location"), "/");
  const missing = await get("/does-not-exist");
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(await missing.text(), /Seite nicht gefunden/);
  const head = await get("/datenschutz", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("share image and browser icons are available with declared dimensions and MIME types", async (t) => {
  const get = await site(t);
  for (const [name, width, height] of [["social-preview.png", 1200, 630], ["favicon-32.png", 32, 32], ["apple-touch-icon.png", 180, 180], ["icon-192.png", 192, 192], ["icon-512.png", 512, 512]]) {
    const response = await get(`/${name}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.equal(response.headers.get("x-robots-tag"), null);
    const data = Buffer.from(await response.arrayBuffer());
    assert.equal(data.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(data.readUInt32BE(16), width);
    assert.equal(data.readUInt32BE(20), height);
  }
  assert.equal((await get("/favicon.ico")).headers.get("content-type"), "image/x-icon");
  assert.match((await get("/icon.svg")).headers.get("content-type"), /image\/svg\+xml/);
  const manifest = await get("/site.webmanifest");
  assert.equal(manifest.headers.get("content-type"), "application/manifest+json");
  assert.equal((await manifest.json()).name, "buerohelfer.ai");
});

test("Vercel build contains only public static files with working local assets and legal links", async () => {
  execFileSync(process.execPath, ["scripts/build-landing.mjs"]);
  const files = await readdir("dist-landing");
  assert.doesNotMatch(files.join(" "), /app\.js|ui\.js|landing\.js|login|admin|\.env|sqlite|hero-options|logo-options/);
  for (const path of ["/", "/impressum", "/datenschutz", "/agb"]) {
    const html = await readFile(`dist-landing/${path === "/" ? "index" : path.slice(1)}.html`, "utf8");
    checkMetadata(html, path);
    assert.doesNotMatch(html, /<script[^>]+src=|auth-form|clerk\.com\/npm/);
    for (const match of html.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)) {
      const target = match[1];
      if (target === "/login") continue;
      const filename = target === "/" ? "index.html" : target.slice(1).includes(".") ? target.slice(1) : `${target.slice(1)}.html`;
      assert.ok(files.includes(filename), `${path} links to missing ${filename}`);
    }
  }
  const home = await readFile("dist-landing/index.html", "utf8");
  assert.match(home, /Demo vereinbaren/);
  assert.match(home, /href="\/login">Anmelden/);
  assert.match(home, /Mehr Details im Dashboard/);
  assert.match(home, /Lisa Bergmann meldet/);
  assert.ok(files.includes("workshop-depth.webp"));
  assert.match(home, /class="landing-page approved-landing"/);
  assert.match(home, /href="\/landing\.css"/);
  assert.match(home, /class="closing-legal"/);
  assert.ok(files.includes("landing.css"));
  const notFound = await readFile("dist-landing/404.html", "utf8");
  assert.match(notFound, /noindex, nofollow/);
  assert.match(notFound, /Seite nicht gefunden/);
  const vercel = JSON.parse(await readFile("vercel.json", "utf8"));
  assert.equal(vercel.outputDirectory, "dist-landing");
  assert.equal(vercel.cleanUrls, true);
  assert.ok(vercel.redirects.some((route) => route.source === "/login" && route.destination === "/"));
});
