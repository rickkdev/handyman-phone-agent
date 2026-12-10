import { loadConfig } from "../src/config.mjs";
import { createApp } from "../src/server.mjs";

let application;
export default async function handler(request, response) {
  application ||= createApp(loadConfig()).catch((error) => {
    application = null;
    throw error;
  });
  const app = await application;
  return app.handler(request, response);
}
