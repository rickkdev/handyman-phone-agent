import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { loadCredentials } from "../src/config.mjs";
import { transcribeAudio } from "../src/transcription.mjs";

const path = process.argv[2];
if (!path || !process.argv.includes("--allow-provider")) {
  process.stderr.write(
    "Aufruf: node scripts/transcription-smoke.mjs SYNTHETISCHE.wav --allow-provider. Nur selbst erzeugte fiktive Sprache verwenden.\n",
  );
  process.exit(2);
}
let report;
try {
  const result = await transcribeAudio(
    { credentials: loadCredentials(process.env.REFERENCE_ENV_PATH) },
    readFileSync(path),
    "audio/wav",
  );
  report = {
    testedAt: new Date().toISOString(),
    integration: "ElevenLabs Scribe",
    fixture: true,
    mode: result.mode,
    nonEmptyTranscript: Boolean(result.text.trim()),
    transcriptCharacters: result.text.length,
    telephoneCall: false,
    whatsappMessage: false,
    limitation:
      "Synthetische Sprache. Keine Bewertung deutscher Gesprächsqualität oder realer WhatsApp-Medien.",
  };
} catch (error) {
  report = {
    testedAt: new Date().toISOString(),
    integration: "ElevenLabs Scribe",
    fixture: true,
    status: "blocked",
    error: error.status
      ? error.message
      : "Transkriptionsprüfung fehlgeschlagen.",
  };
  process.exitCode = 1;
}
mkdirSync(".audit", { recursive: true });
writeFileSync(
  ".audit/transcription-smoke.json",
  JSON.stringify(report, null, 2),
);
process.stdout.write(JSON.stringify(report, null, 2) + "\n");
