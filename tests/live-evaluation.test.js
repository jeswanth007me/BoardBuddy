const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const source = readFileSync(require.resolve("../static/live-evaluation.js"), "utf8");

function studio(options = {}) {
  const el = () => ({ addEventListener(key, fn) { this[key] = fn; } });
  const controls = {};
  const get = id => controls[id] ||= el();
  const model = get("#eval-model");
  model.selectedOptions = [{ dataset: { model: "primary-model" } }];
  const mic = get("#eval-mic"), eligible = get("#eval-eligible");
  const calls = [], audio = {}, engine = {}, window = el();
  const document = { ...el(), querySelector: get };
  let expiry, tick;
  vm.runInNewContext(source, {
    crypto: { randomUUID: () => "attempt" }, window, document, AbortSignal,
    setTimeout(fn, ms) { assert.equal(ms, 120000); expiry = fn; },
    setInterval(fn) { tick = fn; }, clearInterval() {}, clearTimeout() {},
    LiveAudio: class {
      async start(send, fail, authorize) { await authorize(); audio.send = send; }
      stop() { audio.stopped = true; }
      interrupt() { audio.interrupted = true; }
    },
    LiveEngine: class {
      constructor(callbacks) { Object.assign(engine, callbacks); }
      async start(name) { engine.name = name; }
      sendAudio(bytes) { engine.sent = bytes; }
      stop() { engine.stopped = true; }
    },
    async fetch(path, params) {
      assert.equal(path, "/api/live/evaluation");
      const data = JSON.parse(params.body);
      calls.push(data);
      if (data.action === "start") {
        await options.wait;
        const name = options.model || "primary-model";
        return Response.json({ id: "attempt", transport: "gemini", model: name,
          setup: { model: "models/" + name }, token: "auth_tokens/fixture", seconds: 120 });
      }
      return Response.json({ active: false });
    },
  });
  return { get, mic, eligible, calls, model, audio, engine, window, tick: () => tick(), expiry: () => expiry(),
    start() {
      mic.checked = eligible.checked = true;
      mic.change();
      return get("#eval-start").click();
    } };
}

test("evaluation requires both consents, blocks camera, and revocation cuts pending chunks", async () => {
  const s = studio();
  s.mic.checked = true;
  await s.get("#eval-start").click();
  assert.deepEqual(s.calls, []);
  await s.start();
  assert.deepEqual(s.calls[0], { action: "start", choice: "primary", attempt: "attempt",
    microphone: true, eligible: true, camera: false });
  s.engine.onMetric("setup", 35);
  assert.match(s.get("#eval-metrics").textContent, /35 ms/);
  s.audio.send("one");
  s.engine.onStatus("reconnecting");
  assert.ok(s.audio.interrupted);
  s.audio.send("two");
  s.mic.checked = false;
  s.mic.change();
  s.audio.send("three");
  assert.equal(s.engine.sent, "one");
  assert.ok(s.engine.stopped && s.audio.stopped);
  assert.equal(s.calls.at(-1).action, "stop");
});

test("manual fallback only, quota ends evaluation and no credential enters controls", async () => {
  const s = studio({ model: "fallback-model" });
  s.model.value = "fallback";
  s.model.selectedOptions[0].dataset.model = "fallback-model";
  await s.start();
  assert.equal(s.engine.name, "fallback-model");
  s.engine.onDisconnect("quota");
  assert.match(s.get("#live-status").textContent, /Quota/);
  assert.deepEqual(s.calls.map(c => c.action), ["start", "stop"]);
  assert.doesNotMatch(JSON.stringify(s.calls) + s.get("#live-status").textContent, /auth_tokens/);
});

test("stale or substituted grants never connect or start the microphone", async () => {
  let resolve;
  const s = studio({ wait: new Promise(done => { resolve = done; }) });
  const pending = s.start();
  s.get("#eval-stop").click();
  resolve();
  await pending;
  const other = studio({ model: "unselected" });
  await other.start();
  for (const x of [s, other]) {
    assert.equal(x.engine.name, undefined);
    assert.equal(x.audio.send, undefined);
    assert.equal(x.calls.at(-1).action, "stop");
  }
});

test("expiry, authorization loss and page exit close both devices", async () => {
  for (const end of [s => s.expiry(), s => s.tick(), s => s.window.pagehide()]) {
    const s = studio();
    await s.start();
    await end(s);
    assert.ok(s.audio.stopped && s.engine.stopped);
    assert.ok(!s.mic.checked && !s.eligible.checked);
  }
});
