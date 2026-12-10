import { rm } from "node:fs/promises";
import { resolve } from "node:path";

await rm(resolve("dist-landing"), { recursive: true, force: true });
throw new Error(
  "The website requires login and cannot be exported as public static files. Host the authenticated Node.js application with persistent storage instead.",
);
