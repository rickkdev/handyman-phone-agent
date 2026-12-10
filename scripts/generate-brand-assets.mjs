import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const temporary = await mkdtemp(join(tmpdir(), "buerohelfer-assets-"));
try {
  for (const [filename, size] of [["favicon-32.png", 32], ["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512]]) {
    const source = (await readFile("public/icon.svg", "utf8")).replace('<svg ', `<svg width="${size}" height="${size}" `);
    const input = join(temporary, "icon.svg");
    await writeFile(input, source);
    execFileSync("sips", ["-s", "format", "png", input, "--out", `public/${filename}`]);
  }
  execFileSync("sips", ["-s", "format", "png", "public/social-preview.svg", "--out", "public/social-preview.png"]);
  const png = await readFile("public/favicon-32.png");
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header[6] = 32;
  header[7] = 32;
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);
  await writeFile("public/favicon.ico", Buffer.concat([header, png]));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
