import { fail, text } from "./domain.mjs";

export const audioTypes = [
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/mp4",
  "audio/mpeg",
];

export async function transcribeAudio(config, audio, contentType) {
  if (!audioTypes.includes(contentType))
    fail(415, "Dieses Audioformat wird nicht unterstützt.");
  if (audio.length < 100)
    fail(400, "Die Aufnahme enthält keine verwertbaren Audiodaten.");
  if (audio.length > 10 * 1024 * 1024)
    fail(413, "Die Aufnahme ist größer als 10 MB.");
  if (!config.credentials.ELEVENLABS_API_KEY)
    fail(
      503,
      "Sprachtranskription benötigt ELEVENLABS_API_KEY. Bitte die Angaben vorerst als Text eingeben.",
    );
  const form = new FormData();
  form.append(
    "file",
    new Blob([audio], { type: contentType }),
    `aufnahme.${contentType.split("/")[1]}`,
  );
  form.append("model_id", "scribe_v1");
  form.append("language_code", "deu");
  form.append("tag_audio_events", "false");
  const result = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": config.credentials.ELEVENLABS_API_KEY },
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  if (!result.ok)
    fail(
      502,
      `Der Transkriptionsanbieter konnte die Aufnahme nicht verarbeiten. Status ${result.status}. Bitte Text eingeben.`,
    );
  const data = await result.json();
  return {
    text: text(data.text, "Transkription", 24000),
    mode: "elevenlabs_scribe",
    notice:
      "Bitte die Transkription prüfen. Die Aufnahme wurde nicht lokal gespeichert.",
  };
}

export async function transcribeWhatsAppMedia(config, params) {
  if (Number(params.NumMedia) !== 1)
    fail(422, "Bitte genau eine Sprachnachricht auf einmal senden.");
  const contentType = String(params.MediaContentType0 || "").split(";")[0];
  if (!audioTypes.includes(contentType))
    fail(415, "Bitte eine unterstützte Audio-Sprachnachricht senden.");
  let url;
  try {
    url = new URL(params.MediaUrl0);
  } catch {
    fail(400, "Ungültige Audio-Adresse.");
  }
  const accountSid = config.credentials.TWILIO_ACCOUNT_SID,
    token = config.credentials.TWILIO_AUTH_TOKEN;
  if (
    url.protocol !== "https:" ||
    url.hostname !== "api.twilio.com" ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(`/2010-04-01/Accounts/${accountSid}/Messages/`)
  )
    fail(403, "Die Audio-Adresse gehört nicht zum verbundenen Twilio-Konto.");
  let media;
  for (let redirects = 0; redirects < 4; redirects++) {
    const headers =
      url.hostname === "api.twilio.com"
        ? {
            Authorization: `Basic ${Buffer.from(`${accountSid}:${token}`).toString("base64")}`,
          }
        : {};
    media = await fetch(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
    if (![301, 302, 303, 307, 308].includes(media.status)) break;
    const next = new URL(media.headers.get("location") || "", url);
    if (
      next.protocol !== "https:" ||
      !["api.twilio.com", "media.twiliocdn.com"].includes(next.hostname) ||
      next.username ||
      next.password
    )
      fail(
        502,
        "Der Audio-Download verwendet eine noch nicht freigegebene Anbieteradresse. Bitte die Angaben als Text senden.",
      );
    url = next;
  }
  if (!media?.ok)
    fail(
      502,
      "Die Sprachnachricht konnte nicht geladen werden. Bitte Text senden.",
    );
  const declaredSize = Number(media.headers.get("content-length") || 0);
  if (declaredSize > 10 * 1024 * 1024)
    fail(413, "Die Sprachnachricht ist größer als 10 MB.");
  const chunks = [];
  let size = 0;
  for await (const chunk of media.body) {
    size += chunk.length;
    if (size > 10 * 1024 * 1024)
      fail(413, "Die Sprachnachricht ist größer als 10 MB.");
    chunks.push(chunk);
  }
  return transcribeAudio(config, Buffer.concat(chunks), contentType);
}
