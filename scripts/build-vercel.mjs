import { mkdir, writeFile } from "node:fs/promises";
await mkdir("dist-vercel", { recursive: true });
await writeFile("dist-vercel/.gitkeep", "");
