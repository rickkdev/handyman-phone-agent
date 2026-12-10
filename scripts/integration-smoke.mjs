import { mkdirSync, writeFileSync } from "node:fs";
import { loadCredentials } from "../src/config.mjs";
import { openDatabase } from "../src/db.mjs";
import { register } from "../src/auth.mjs";
import { extractWithAI } from "../src/ai.mjs";

if (!process.argv.includes("--allow-provider")) {
  process.stderr.write(
    "Nur mit --allow-provider wird ein isolierter KI-Test mit ausdrücklich fiktiven Daten an Vapi übertragen. Keine Anrufe oder Nachrichten.\n",
  );
  process.exit(2);
}
const db = await openDatabase(":memory:");
const owner = await register(db, {
  businessName: "Fiktiver KI-Prüfbetrieb",
  phone: "+4917000009999",
  password: "synthetisches-pruefpasswort",
});
let report;
try {
  const result = await extractWithAI(
    db,
    { credentials: loadCredentials(process.env.REFERENCE_ENV_PATH) },
    owner.user.id,
    {
      mode: "ai",
      consent: true,
      version: 1,
      text: "Dies sind fiktive Testdaten. Unser Betrieb heißt Testwerk Linden. Wir reparieren Heizungen und warten Wärmepumpen in München und Umgebung. Montag bis Freitag öffnen wir von 8 bis 17 Uhr. Rückrufe nehmen wir nur von 10 bis 12 Uhr an. Unsere Zeitzone ist Europe/Berlin. Bei unbekannten Antworten bitte keine Fakten erfinden, sondern einen Rückruf anbieten.",
    },
  );
  report = {
    testedAt: new Date().toISOString(),
    integration: "Vapi Chat",
    fixture: true,
    realTelephoneCall: false,
    realWhatsAppMessage: false,
    mode: result.mode,
    applied: result.applied,
    approved: result.approved !== null,
    extractedFields: Object.keys(result.draft).filter((k) => result.draft[k]),
    questions: result.questions,
    contradictions: result.contradictions,
    cleanup: result.cleanup,
  };
  if (
    result.mode !== "vapi_ai" ||
    !result.applied ||
    result.approved !== null ||
    !result.draft.services.includes("Heiz")
  )
    throw Error("Die echte KI-Antwort erfüllt den synthetischen Test nicht.");
} catch (error) {
  report = {
    testedAt: new Date().toISOString(),
    integration: "Vapi Chat",
    fixture: true,
    status: "blocked",
    error: error.status
      ? error.message
      : "Synthetischer KI-Test fehlgeschlagen.",
    realTelephoneCall: false,
    realWhatsAppMessage: false,
  };
  process.exitCode = 1;
} finally {
  db.close();
  mkdirSync(".audit", { recursive: true });
  writeFileSync(".audit/ai-smoke.json", JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
}
