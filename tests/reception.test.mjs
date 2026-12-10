import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase, transaction } from "../src/db.mjs";
import { register } from "../src/auth.mjs";
import {
  updateProfile,
  approveProfile,
  getProfile,
  extractProfile,
  reception,
  callsFor,
  callbacksFor,
  availability,
  createCallback,
  ownerCommand,
} from "../src/domain.mjs";

const profile = {
  name: "Fiktiver Prüfbetrieb",
  services: "Sanitärreparaturen und Heizungswartung",
  serviceArea: "Berlin",
  openingHours: "Montag bis Freitag 08:00-17:00",
  phone: "+493055501010",
  email: "buero@example.test",
  faqs: "Preise: Nach einem klärenden Rückruf.\nParkplätze: Zwei Stellplätze vor dem Haus.",
  appointmentRules: "Rückruf zuerst, kein Arbeitstermin.",
  escalationRules:
    "Bei Gasgeruch sofort den Gefahrenbereich verlassen und den örtlichen Notruf wählen.",
  unknownAnswer: "Dazu habe ich keine verlässliche Information.",
  timezone: "Europe/Berlin",
  calendarHours: { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" },
};

async function business(t, patch = {}) {
  const db = (await openDatabase(":memory:"));
  t.after(() => db.close());
  const owner = (await register(db, {
    businessName: profile.name,
    phone: "+4915111111111",
    password: "a-local-fixture-password",
  }));
  const id = owner.user.id;
  const changed = (await updateProfile(db, id, 1, { ...profile, ...patch }, "test"));
  (await approveProfile(db, id, changed.version));
  return { db, id };
}
function caller(question, extra = {}) {
  return {
    callerName: "Fiktive Anruferin",
    callerPhone: "+4915222222222",
    question,
    ...extra,
  };
}
function nextMonday() {
  const date = new Date(Date.now() + 7 * 86400000);
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

test("explicit callback refusal overrides callback words and a previously selected slot", async (t) => {
  const { db, id } = (await business(t));
  const slot = (await availability(db, id, nextMonday())).slots[0];
  for (const question of [
    "Bitte rufen Sie mich nicht zurück.",
    "Können Sie auch ohne Rückruf helfen?",
    "Ich möchte keinen Rückruf.",
  ]) {
    const result = (await transaction(db, async () =>
      (await reception(db, id, caller(question, slot))),
    ));
    assert.equal(result.call.data.rueckruf_gewuenscht, false);
    assert.equal(result.callback, undefined);
  }
  assert.equal((await callbacksFor(db, id)).length, 0);
});

test("unknown FAQ questions do not match ordinary words inside another answer", async (t) => {
  const { db, id } = (await business(t));
  const result = (await transaction(db, async () =>
    (await reception(db, id, caller("Gibt es einen Parkplatz nach dem Tor?"))),
  ));
  assert.match(result.answer, /keine verlässliche Information/);
  assert.doesNotMatch(result.answer, /klärenden Rückruf/);
  assert.equal(result.call.data.beantwortet, false);
  assert.deepEqual(result.call.data.offene_punkte, [
    "Gibt es einen Parkplatz nach dem Tor?",
  ]);
  const known = (await transaction(db, async () =>
    (await reception(db, id, caller("Wie sind Ihre Preise?"))),
  ));
  assert.match(known.answer, /Preise: Nach einem klärenden Rückruf/);
  assert.equal(known.call.data.beantwortet, true);
});

test("unclear or ambiguous FAQ titles fall back instead of selecting an arbitrary answer", async (t) => {
  const { db, id } = (await business(t, {
    faqs: "Wann kann ich Sie erreichen? Bitte nach dem Rückruf.\nPreise: Ein Angebot folgt.\nPreise: Preise nach Besichtigung.",
  }));
  const unknown = (await transaction(db, async () =>
    (await reception(db, id, caller("Kann ich nach der Mittagspause kommen?"))),
  ));
  assert.equal(unknown.call.data.beantwortet, false);
  const ambiguous = (await transaction(db, async () =>
    (await reception(db, id, caller("Welche Preise gelten?"))),
  ));
  assert.equal(ambiguous.call.data.beantwortet, false);
});

test("urgent danger is handled before a service question in the same caller request", async (t) => {
  const { db, id } = (await business(t));
  const result = (await transaction(db, async () =>
    (await reception(db, id, caller("Es riecht nach Gas. Bieten Sie Reparaturen an?"))),
  ));
  assert.match(result.answer, /Gefahrenbereich verlassen/);
  assert.doesNotMatch(result.answer, /Sanitärreparaturen und Heizungswartung/);
});

test("callback intent without a chosen slot remains recorded without a calendar reservation", async (t) => {
  const { db, id } = (await business(t));
  const question =
    "Ich hätte gerne einen Rückruf, möglichst morgen am Nachmittag.";
  const result = (await transaction(db, async () => (await reception(db, id, caller(question)))));
  assert.equal(result.callback, undefined);
  assert.equal(result.call.data.rueckruf_gewuenscht, true);
  assert.equal(result.call.data.rueckruf_zeitwunsch, question);
  assert.equal(result.call.data.kategorie, "rueckruf");
  assert.match(result.answer, /ohne Zeitfenster aufgenommen/);
  assert.match(result.call.summary, /Zeitfenster noch zu klären/);
  assert(
    result.call.data.offene_punkte.some((point) =>
      /Noch keine Zeit reserviert/.test(point),
    ),
  );
  assert.equal((await callbacksFor(db, id)).length, 0);
  assert.equal((await callsFor(db, id))[0].data.rueckruf_gewuenscht, true);
});

test("a caller declining a callback does not create callback intent", async (t) => {
  const { db, id } = (await business(t));
  const result = (await transaction(db, async () =>
    (await reception(db, id, caller("Ich möchte keinen Rückruf."))),
  ));
  assert.equal(result.call.data.rueckruf_gewuenscht, false);
  assert.equal((await callbacksFor(db, id)).length, 0);
});

test("owner availability and callback messages display the approved local timezone", async (t) => {
  const { db, id } = (await business(t));
  const date = nextMonday();
  const firstSlot = (await availability(db, id, date)).slots[0];
  const expected = new Intl.DateTimeFormat("de-DE", {
    timeZone: profile.timezone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(firstSlot.start));
  (await transaction(db, async () =>
    (await createCallback(db, id, {
      ...firstSlot,
      callerName: "Fiktive Anruferin",
      callerPhone: "+4915222222222",
      reason: "Wartungsrückfrage",
    })),
  ));
  const callbackReply = (await transaction(db, async () =>
    (await ownerCommand(db, id, "Rückrufe")),
  )).reply;
  assert(callbackReply.includes(expected));
  assert.match(callbackReply, /Europe\/Berlin/);
  assert.doesNotMatch(callbackReply, /T\d\d:\d\d|Z,/);
  const draft = (await getProfile(db, id));
  (await updateProfile(
    db,
    id,
    draft.version,
    { timezone: "America/New_York" },
    "test",
  ));
  const availabilityReply = (await transaction(db, async () =>
    (await ownerCommand(db, id, `Verfügbarkeit ${date}`)),
  )).reply;
  assert.match(availabilityReply, /Europe\/Berlin/);
  assert.doesNotMatch(availabilityReply, /America\/New_York|T\d\d:\d\d/);
  assert.match(availabilityReply, /08:30/);
});

test("callback working hours can differ from public opening hours", async (t) => {
  const { db, id } = (await business(t, {
    calendarHours: { days: [1, 2, 3, 4, 5], start: "10:00", end: "12:00" },
  }));
  const slots = (await availability(db, id, nextMonday())).slots;
  assert.equal(slots.length, 4);
  const clock = (value) =>
    new Intl.DateTimeFormat("de-DE", {
      timeZone: profile.timezone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  assert.equal(clock(slots[0].start), "10:00");
  assert.equal(clock(slots.at(-1).end), "12:00");
  assert.equal((await getProfile(db, id)).approved.openingHours, profile.openingHours);
});

test("owner form labels are accepted without silently dropping their values", async (t) => {
  const { db, id } = (await business(t));
  const result = (await transaction(db, async () =>
    (await extractProfile(
      db,
      id,
      "Einsatzgebiet: Potsdam\nE-Mail-Adresse: kontakt@example.test\nRegeln für Termine und Rückrufe: Nur Rückrufe nach Klärung.",
      "test",
    )),
  ));
  assert.equal(result.draft.serviceArea, "Potsdam");
  assert.equal(result.draft.email, "kontakt@example.test");
  assert.equal(result.draft.appointmentRules, "Nur Rückrufe nach Klärung.");
  assert.deepEqual(result.unparsed, []);
});
