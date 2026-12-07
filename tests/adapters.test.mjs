import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadCredentials } from "../src/config.mjs";
import { validTwilioSignature } from "../src/webhooks.mjs";
import {
  transcribeAudio,
  transcribeWhatsAppMedia,
} from "../src/transcription.mjs";

test("credential loader allowlists only server provider values and never imports reference database or number", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credential-fixture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  await writeFile(
    file,
    "VAPI_API_KEY=fixture-key\nDATABASE_URL=never-load\nTWILIO_PHONE_NUMBER=never-assign\nVAPI_WEBHOOK_SECRET=never-reuse\nELEVENLABS_API_KEY=fixture-audio\n",
  );
  const result = loadCredentials(file);
  assert.equal(result.DATABASE_URL, undefined);
  assert.equal(result.TWILIO_PHONE_NUMBER, undefined);
  assert.equal(result.VAPI_WEBHOOK_SECRET, undefined);
  assert.equal(typeof result.VAPI_API_KEY, "string");
});

test("Twilio form validation matches a fixed HMAC fixture and rejects changed URLs", () => {
  const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
  const params = {
    CallSid: "CA1234567890ABCDE",
    Caller: "+14158675310",
    Digits: "1234",
    From: "+14158675310",
    To: "+18005551212",
  };
  assert.equal(
    validTwilioSignature(url, params, "GvWf1cFY/Q7PnoempGyD5oXAezc=", "12345"),
    true,
  );
  assert.equal(
    validTwilioSignature(
      url + "&changed=1",
      params,
      "GvWf1cFY/Q7PnoempGyD5oXAezc=",
      "12345",
    ),
    false,
  );
});

test("audio adapter sends binary audio server-side and returns an explicit provider mode with mocked provider fixture", async (t) => {
  let request;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    request = { url, options };
    return Response.json({ text: "Leistungen: Heizungswartung" });
  });
  const config = { credentials: { ELEVENLABS_API_KEY: "test-audio-key" } };
  const result = await transcribeAudio(
    config,
    Buffer.alloc(1000),
    "audio/webm",
  );
  assert.equal(request.url, "https://api.elevenlabs.io/v1/speech-to-text");
  assert.equal(request.options.headers["xi-api-key"], "test-audio-key");
  assert.equal(request.options.body.get("language_code"), "deu");
  assert.equal(result.text, "Leistungen: Heizungswartung");
  assert.equal(result.mode, "elevenlabs_scribe");
});

test("WhatsApp media adapter rejects arbitrary hosts before any outbound network request", async (t) => {
  let called = false;
  t.mock.method(globalThis, "fetch", async () => {
    called = true;
    throw Error("Must not fetch");
  });
  const config = {
    credentials: {
      TWILIO_ACCOUNT_SID: "ACfixture",
      TWILIO_AUTH_TOKEN: "fixture",
    },
  };
  await assert.rejects(
    () =>
      transcribeWhatsAppMedia(config, {
        NumMedia: "1",
        MediaContentType0: "audio/ogg",
        MediaUrl0: "https://attacker.test/audio",
      }),
    /gehört nicht/,
  );
  assert.equal(called, false);
});
