import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(
  new URL("../public/app.js", import.meta.url),
  "utf8",
).replace(/^init\(\);\r?$/m, "");

function profileUI({
  tab = "form",
  fetch,
  getUserMedia,
  MediaRecorder,
  URL,
} = {}) {
  const nodes = new Map();
  function node(selector) {
    if (!nodes.has(selector)) {
      nodes.set(selector, {
        classList: { add() {}, remove() {} },
        addEventListener(type, handler) {
          this["on" + type] = handler;
        },
        setAttribute(name, value) {
          this[name] = value;
        },
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
      });
    }
    return nodes.get(selector);
  }
  const saved = {
    profile: {
      draft: {
        name: "Prüfbetrieb",
        timezone: "Europe/London",
        calendarHours: { days: [2, 4], start: "10:00", end: "13:00" },
      },
      version: 3,
      gaps: [],
    },
    callbacks: [],
    onboardingCalls: [{ detail: "Ihr Einrichtungsanruf ist vorgemerkt." }],
  };
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((day) => ({
    value: String(day),
    checked: saved.profile.draft.calendarHours.days.includes(day),
  }));
  const sandbox = vm.createContext({
    document: {
      querySelector: node,
      querySelectorAll: (selector) =>
        selector === "[name=calendarDay]" ? weekdays : [],
    },
    window: { addEventListener() {}, MediaRecorder },
    location: { hash: "#profile" },
    navigator: { mediaDevices: { getUserMedia } },
    setTimeout() {},
    clearTimeout() {},
    Blob,
    MediaRecorder,
    URL,
    FormData: class extends URLSearchParams {
      constructor(form) {
        super(form.entries);
      }
    },
    fetch: (path, options) =>
      path === "/api/state"
        ? Promise.resolve(Response.json(saved))
        : fetch(path, options),
    saved,
    tab,
  });
  const run = (code) => vm.runInContext(code, sandbox);
  run(source);
  run(
    'session = {user: {id: "local"}, csrfToken: "fixture"}; state = saved; profileTab = tab; render();',
  );
  return { run, node, weekdays };
}

test("profile form renders and submits the saved custom weekdays, hours and timezone", async () => {
  let request;
  const { node } = profileUI({
    fetch(path, options) {
      request = { path, options };
      return Response.json({});
    },
  });
  const html = node("#app").innerHTML;
  const selectedZone = html.match(/<option selected>([^<]+)<\/option>/)?.[1];
  const checkedDays = [
    ...html.matchAll(/name="calendarDay" value="(\d)" checked/g),
  ].map((m) => m[1]);
  const start = html.match(/name="calendarStart" value="([^"]+)"/)?.[1];
  const end = html.match(/name="calendarEnd" value="([^"]+)"/)?.[1];
  assert.equal(selectedZone, "Europe/London");
  assert.deepEqual(checkedDays, ["2", "4"]);
  const form = node("#profile-form");
  form.entries = [
    ["timezone", selectedZone],
    ["calendarStart", start],
    ["calendarEnd", end],
    ...checkedDays.map((day) => ["calendarDay", day]),
  ];
  await form.onsubmit({ target: form, preventDefault() {} });
  assert.equal(request.path, "/api/profile");
  assert.equal(request.options.method, "PATCH");
  assert.deepEqual(JSON.parse(request.options.body), {
    version: 3,
    patch: {
      timezone: "Europe/London",
      calendarHours: { days: [2, 4], start: "10:00", end: "13:00" },
    },
  });
});

test("a profile rendered from saved state shows the requested onboarding call and prevents requesting it again", () => {
  const { node } = profileUI();
  assert.match(node("#app").innerHTML, /disabled>Bereits vorgemerkt<\/button>/);
  assert.match(
    node("#app").innerHTML,
    /Ihr Einrichtungsanruf ist vorgemerkt\./,
  );
  node("#interview-consent").onchange({ target: { checked: true } });
  assert.equal(node("#request-interview").disabled, true);
});

test("loading sample data during recording stops the recorder and releases the microphone", async () => {
  let stopped = false;
  let capture;
  class Recorder {
    constructor() {
      capture = this;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
    }
  }
  const { node, run, weekdays } = profileUI({
    tab: "voice",
    getUserMedia: async () => ({
      getTracks: () => [
        {
          stop() {
            stopped = true;
          },
        },
      ],
    }),
    MediaRecorder: Recorder,
  });
  await node("#record").onclick();
  assert.equal(capture.state, "recording");
  node("#example-profile").onclick();
  assert.equal(capture.state, "inactive");
  assert.equal(stopped, true);
  capture.onstop();
  assert.equal(run("recordedBlob"), null);
  assert.equal(run("profileTab"), "form");
  assert.equal(node("[name=calendarStart]").value, "08:00");
  assert.equal(node("[name=calendarEnd]").value, "17:00");
  assert.deepEqual(
    weekdays.filter((field) => field.checked).map((field) => field.value),
    ["1", "2", "3", "4", "5"],
  );
});

test("late microphone and transcription failures preserve the new profile view", async () => {
  const permission = Promise.withResolvers();
  const upload = Promise.withResolvers();
  const { node, run } = profileUI({
    tab: "voice",
    getUserMedia: () => permission.promise,
    MediaRecorder: class {},
    fetch: () => upload.promise,
  });
  const pendingRecording = node("#record").onclick();
  run('recordedBlob = new Blob(["fixture"], {type: "audio/webm"})');
  node("#audio-consent").checked = true;
  const pendingUpload = node("#transcribe").onclick();
  node("#example-profile").onclick();
  node("#audio-status").textContent = "Neue Ansicht";
  node("#transcribe").disabled = true;
  permission.reject(new Error("Alte Mikrofonfreigabe"));
  upload.reject(new Error("Alte Übertragung"));
  await Promise.all([pendingRecording, pendingUpload]);
  assert.equal(node("#audio-status").textContent, "Neue Ansicht");
  assert.equal(node("#transcribe").disabled, true);
});

test("voice extraction keeps the clarification dialog and shows that no changes were applied", async () => {
  let extraction;
  const revoked = [];
  const { node, run } = profileUI({
    tab: "voice",
    URL: { revokeObjectURL: (url) => revoked.push(url) },
    fetch(path, options) {
      if (path === "/api/voice/transcribe")
        return Response.json({ text: "Audionotiz" });
      assert.equal(path, "/api/profile/extract");
      extraction = JSON.parse(options.body);
      return Response.json({
        applied: false,
        questions: ["Montag oder Dienstag?"],
        contradictions: ["Zwei Öffnungszeiten"],
        unparsed: ["Weitere Angabe"],
      });
    },
  });
  run(
    'recordedBlob = new Blob(["fixture"], {type: "audio/webm"}); audioUrl = "blob:local-playback";',
  );
  node("#audio-consent").checked = true;
  await node("#transcribe").onclick();
  assert.match(node("#modal").innerHTML, /Transkription prüfen/);
  node("#transcription-text").value = "Korrigierter Text";
  node("#audio-ai-consent").checked = true;
  await node("#extract-audio").onclick();
  assert.deepEqual(extraction, {
    text: "Korrigierter Text",
    source: "web",
    mode: "ai",
    consent: true,
    version: 3,
  });
  assert.equal(node("#modal").open, true);
  for (const phrase of [
    "Keine Änderungen übernommen.",
    "Montag oder Dienstag?",
    "Zwei Öffnungszeiten",
    "Weitere Angabe",
  ]) {
    assert.ok(node("#modal").innerHTML.includes(phrase), phrase);
  }
  assert.match(node("#toast").textContent, /Keine Änderungen übernommen/);
  assert.equal(run("recordedBlob"), null);
  assert.deepEqual(revoked, ["blob:local-playback"]);
});
