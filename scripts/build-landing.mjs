import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { publicPages, renderPublicDocument, renderNotFoundDocument, robots, sitemap } from "../src/public-pages.mjs";

const output = resolve("dist-landing");
const origin = "https://buerohelfer.ai";
const template = await readFile("public/index.html", "utf8");
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const path of Object.keys(publicPages)) {
  const name = path === "/" ? "index" : path.slice(1);
  await writeFile(resolve(output, `${name}.html`), renderPublicDocument(template, path, origin, { publicOnly: true }));
}
for (const filename of ["style.css", "landing.css", "icon.svg", "favicon.ico", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "site.webmanifest", "social-preview.png", "whatsapp-wallpaper.svg", "workshop-depth.webp"]) {
  await copyFile(resolve("public", filename), resolve(output, filename));
}
await writeFile(resolve(output, "404.html"), renderNotFoundDocument(template));
await writeFile(resolve(output, "robots.txt"), robots(origin));
await writeFile(resolve(output, "sitemap.xml"), sitemap(origin));
process.stdout.write("Built public landing and legal pages in dist-landing. No customer app or credentials included.\n");
