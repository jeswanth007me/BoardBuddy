const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const script = ["studio-controls", "live-multimodal"].map(name =>
  readFileSync(require.resolve("../static/" + name + ".js"), "utf8")).join("\n");

function studio({ minutes = "2", expired = false, delay = false } = {}) {
  const el = () => ({ focus() { this.focused = true; }, setAttribute(key, value) { this[key] = value; }, addEventListener(name, fn) { this[name] = fn; } });
  const elements = {};
  const get = id => elements[id] ||= el();
  get('meta[name="offline-minutes"]').content = minutes;
  get("video").play = async () => {};
  const track = { stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const phone = { dataset: { frameId: "1" } };
  const window = {
    ...el(), boardBuddyPhoneSource: () => phone,
    dispatchEvent(event) { this[event.type]?.(event); },
  };
  const document = { ...el(), querySelector: sel => get(sel.replace("#local-", "")) };
  let grant;
  const permission = new Promise(resolve => { grant = () => resolve(stream); });
  const timers = new Map();
  const audio = {}, engine = {}, offered = [], posts = [];
  vm.runInNewContext(script, {
    document, window, AbortSignal, Event,
    setInterval(fn, ms) { timers.set(ms, fn); return ms; },
    clearInterval(ms) { timers.delete(ms); }, setTimeout(fn, ms) { timers.set(ms, fn); return ms; }, clearTimeout(ms) { timers.delete(ms); },
    navigator: { mediaDevices: { getUserMedia(opts) {
      assert.equal(opts.audio, false);
      assert.equal(opts.video, true);
      return delay ? permission : stream;
    } } },
    LiveAudio: class {
      async start(send, fail, authorize) { await authorize(); audio.send = send; }
      stop() { audio.stopped = true; }
      play(bytes) { audio.played = bytes.length; }
      interrupt() { audio.interrupted = true; }
    },
    LiveEngine: class {
      constructor(opts) { Object.assign(engine, opts); }
      async start() {}
      stop() { engine.stopped = true; }
      sendAudio() { return true; }
      allowFrames() { engine.allowed = true; return true; }
      revokeFrames() { engine.allowed = false; }
      offerFrame(source) { offered.push(source); engine.onFrame(); return true; }
    },
    async fetch(path, opts) {
      if (path === "/api/offline/presence") return Response.json({ active: !expired });
      assert.equal(path, "/api/live/session");
      const body = JSON.parse(opts.body);
      posts.push(body);
      if (body.action === "start") return Response.json({ transport: "mock", id: "test",
        camera: false, microphone: true, model: "mock" });
      return Response.json({ active: !expired, camera: false });
    },
  });
  return { window, document, audio, engine, track, phone, offered, posts, get, timers, grant,
    async start() {
      get("mic").checked = true;
      get("mic").change();
      await get("start").click();
    },
    select(value) {
      get("source").value = value;
      get("source").change();
      get("frames").checked = true;
      get("frames").change();
    } };
}

test("simultaneous microphone, laptop preview, playback and immediate selection revocation", async () => {
  const s = studio();
  await s.get("preview").click();
  assert.equal(s.posts.length, 0);
  await s.start();
  const tick = s.timers.get(1000);
  tick();
  assert.equal(s.offered.length, 0);
  s.select("laptop");
  assert.equal(s.offered[0], s.get("video"));
  s.get("tone").click();
  assert.equal(s.audio.played, 48000);
  s.get("cut").click();
  assert.ok(s.audio.interrupted);
  s.audio.send();
  s.get("frames").checked = false;
  s.get("frames").change();
  tick();
  assert.ok(!s.engine.allowed && !s.track.stopped);
  assert.match(s.get("count").textContent, /1 audio chunks · 1 selected frames/);
  s.select("laptop");
  s.track.onended();
  assert.ok(s.track.stopped && !s.engine.allowed && !s.audio.stopped);
  s.get("stop").click();
  assert.ok(s.audio.stopped && s.engine.stopped);
  assert.equal(s.timers.size, 0);
  assert.deepEqual(s.posts, [{ action: "start", microphone: true, camera: false }, { action: "stop", id: "test" }]);
});

test("phone frames are deduplicated and source changes require fresh selection", async () => {
  const s = studio();
  await s.start();
  s.select("phone");
  const tick = s.timers.get(1000);
  tick();
  assert.equal(s.offered.length, 1);
  s.phone.dataset.frameId = "2";
  tick();
  assert.deepEqual(s.offered, [s.phone, s.phone]);
  s.window["boardbuddy-phone-ended"]();
  assert.ok(!s.engine.allowed && !s.get("frames").checked);
  s.select("phone");
  s.get("source").value = "laptop";
  s.get("source").change();
  assert.ok(!s.engine.allowed && !s.get("frames").checked);
  s.document.hidden = true;
  s.document.visibilitychange();
  assert.ok(s.audio.stopped);
});

test("preview-only session loss or late camera permission releases tracks", async () => {
  const s = studio({ expired: true });
  await s.get("preview").click();
  await s.timers.get(3000)();
  assert.ok(s.track.stopped);
  const late = studio({ delay: true });
  const pending = late.get("preview").click();
  late.window.pagehide();
  late.grant();
  await pending;
  assert.ok(late.track.stopped);
  assert.equal(late.get("video").srcObject, null);
});

test("phone loss revokes frame inclusion while audio continues until Stop ends pairing", async () => {
  const s = studio();
  let stops = 0;
  s.window.addEventListener("boardbuddy-media-stop", () => stops++);
  await s.start();
  const tick = s.timers.get(1000);
  s.select("phone");
  s.audio.send();
  tick();
  assert.equal(s.get("count").textContent, "1 audio chunks · 1 selected frames");
  s.window["boardbuddy-phone-ended"]();
  s.phone.dataset.frameId = "2";
  s.audio.send();
  tick();
  assert.equal(s.get("count").textContent, "2 audio chunks · 1 selected frames");
  assert.equal(stops, 0);
  assert.ok(!s.audio.stopped && !s.engine.allowed);
  s.select("phone");
  assert.equal(s.offered.length, 2);
  s.get("stop").click();
  assert.equal(stops, 1);
  assert.ok(s.audio.stopped && !s.engine.allowed);
});

test("revoking microphone consent stops phone sharing and invalidates pending ticks", async () => {
  const s = studio();
  await s.start();
  const tick = s.timers.get(1000);
  s.select("phone");
  let stopped = false;
  s.window.addEventListener("boardbuddy-media-stop", () => { stopped = true; });
  s.get("mic").checked = false;
  s.get("mic").change();
  s.phone.dataset.frameId = "2";
  tick();
  assert.equal(s.offered.length, 1);
  assert.ok(stopped && s.audio.stopped && s.engine.stopped && !s.engine.allowed);
  assert.equal(s.timers.size, 0);
});

test("extended preview offers new phone frames immediately and expires with cleanup", async () => {
  const s = studio({ minutes: "10" });
  await s.start();
  s.select("phone");
  s.phone.dataset.frameId = "2";
  s.window["boardbuddy-phone-frame"]();
  assert.equal(s.offered.length, 2);
  s.timers.get(1000)();
  assert.equal(s.offered.length, 2);
  s.timers.get(600000)();
  assert.ok(s.audio.stopped && s.engine.stopped && !s.engine.allowed);
  s.window["boardbuddy-phone-frame"]();
  assert.equal(s.offered.length, 2);
});

test("redesigned Studio shares microphone, revocation and playback with the local panel", async () => {
  const s = studio(), mic = s.get("#audio-mic-btn"), speaker = s.get("#audio-speaker-btn");
  mic.click();
  assert.ok(s.get("mic").focused && !s.get("mic").checked);
  assert.equal(s.posts.length, 0);
  s.get("mic").checked = true;
  s.get("mic").change();
  await mic.click();
  assert.equal(mic["aria-pressed"], "true");
  assert.equal(speaker["aria-pressed"], "true");
  assert.equal(s.offered.length, 0);
  s.select("phone");
  speaker.click();
  assert.ok(s.audio.interrupted && s.engine.allowed && s.get("tone").disabled);
  s.engine.onAudio(Uint8Array.of(1, 2));
  s.get("tone").click();
  assert.equal(s.audio.played, undefined);
  speaker.click();
  s.engine.onAudio(Uint8Array.of(1, 2));
  assert.equal(s.audio.played, 2);
  s.get("mic").checked = false;
  s.get("mic").change();
  assert.ok(s.audio.stopped && !s.engine.allowed && speaker.disabled);
  assert.equal(mic["aria-pressed"], "false");
  assert.deepEqual(s.posts.map(p => p.action), ["start", "stop"]);
});
