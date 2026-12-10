import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../public/browser-voice.js", import.meta.url), "utf8").replace("export function", "function");
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture({ microphone, createSession } = {}) {
  const states = [], ended = [], timers = new Map(), sockets = [];
  const track = { stopped: false, stop() { this.stopped = true; }, addEventListener() {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const audio = { closed: false, sampleRate: 16000, currentTime: 0, destination: {}, resume: async () => {}, close() { this.closed = true; }, audioWorklet: { addModule: async () => {} }, createMediaStreamSource: () => ({ connect() {}, disconnect() {} }) };
  class Socket {
    static OPEN = 1;
    readyState = 1;
    bufferedAmount = 0;
    sent = [];
    constructor() { sockets.push(this); }
    send(data) { this.sent.push(data); }
    close() { this.readyState = 3; }
  }
  const context = vm.createContext({
    window: { isSecureContext: true, addEventListener() {}, removeEventListener() {} },
    navigator: { mediaDevices: { getUserMedia: microphone || (async () => stream) } },
    AudioContext: function () { return audio; },
    AudioWorkletNode: class { port = {}; connect() {} disconnect() {} },
    WebSocket: Socket, ArrayBuffer, DataView,
    setTimeout(fn) { const id = timers.size + 1; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(source, context);
  const call = context.startBrowserVoice({
    createSession: createSession || (async () => ({ id: "local-call", websocketUrl: "wss://api.vapi.ai/test", maxDurationSeconds: 60 })),
    endSession: async (id) => ended.push(id),
    onState: (state, message) => states.push({ state, message }),
  });
  return { call, track, stream, audio, states, ended, sockets, timers };
}

test("microphone denial reports an actionable error without creating a call", async () => {
  let created = false;
  const f = (await fixture({ microphone: async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); }, createSession: async () => { created = true; } }));
  await tick();
  assert.equal(created, false);
  assert.equal(f.states.at(-1).state, "error");
  assert.match(f.states.at(-1).message, /Mikrofonzugriff verweigert/);
  assert.equal(f.audio.closed, false);
  assert.equal(f.timers.size, 0);
});

test("ending an active conversation releases microphone, socket and audio", async () => {
  const f = (await fixture());
  await tick();
  const socket = f.sockets[0];
  socket.onopen();
  assert.equal(f.states.at(-1).state, "active");
  f.call.stop();
  f.call.stop();
  await tick();
  assert.equal(f.track.stopped, true);
  assert.equal(f.audio.closed, true);
  assert.equal(socket.readyState, 3);
  assert.deepEqual(f.ended, ["local-call"]);
  assert.deepEqual(socket.sent.map(JSON.parse), [{ type: "end-call" }]);
  assert.equal(f.states.at(-1).state, "ended");
  assert.equal(f.timers.size, 0);
});

test("closing while microphone permission is pending stops a late stream", async () => {
  let resolve;
  const permission = new Promise((done) => { resolve = done; });
  const f = (await fixture({ microphone: () => permission }));
  await tick();
  f.call.stop();
  resolve(f.stream);
  await tick();
  assert.equal(f.track.stopped, true);
  assert.equal(f.sockets.length, 0);
  assert.equal(f.states.at(-1).state, "ended");
});

test("closing while the server connects ends the late session without opening audio", async () => {
  let resolve;
  const pending = new Promise((done) => { resolve = done; });
  const f = (await fixture({ createSession: () => pending }));
  await tick();
  f.call.stop();
  resolve({ id: "late-call" });
  await tick();
  assert.deepEqual(f.ended, ["late-call"]);
  assert.equal(f.track.stopped, true);
  assert.equal(f.sockets.length, 0);
});

test("provider errors release the microphone and show retryable failure", async () => {
  const f = (await fixture());
  await tick();
  f.sockets[0].onerror();
  assert.equal(f.track.stopped, true);
  assert.equal(f.audio.closed, true);
  assert.equal(f.states.at(-1).state, "error");
  assert.equal(f.timers.size, 0);
});

test("server setup errors release a granted microphone", async () => {
  const f = (await fixture({ createSession: async () => { throw new Error("Der Vapi-Zugang fehlt."); } }));
  await tick();
  assert.equal(f.track.stopped, true);
  assert.equal(f.audio.closed, true);
  assert.match(f.states.at(-1).message, /Vapi-Zugang fehlt/);
});

test("audio capture sends mono signed PCM16 and leaves speaker output silent", () => {
  let Processor;
  const chunks = [];
  const context = vm.createContext({ AudioWorkletProcessor: class { port = { postMessage: (data) => chunks.push(data) }; }, registerProcessor(name, value) { assert.equal(name, "voice-capture"); Processor = value; }, Int16Array });
  vm.runInContext(readFileSync(new URL("../public/voice-capture.js", import.meta.url), "utf8"), context);
  const processor = new Processor();
  const input = new Float32Array(1024);
  input.set([-1, 0, 1, 2, -2]);
  processor.process([[input]]);
  assert.equal(chunks.length, 1);
  assert.deepEqual([...new Int16Array(chunks[0]).slice(0, 5)], [-32768, 0, 32767, 32767, -32768]);
});
