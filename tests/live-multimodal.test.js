const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const script = readFileSync(require.resolve("../static/live-multimodal.js"), "utf8");

function studio({ expired = false, delay = false } = {}) {
  const el = () => ({ addEventListener(name, fn) { this[name] = fn; } });
  const elements = {};
  const get = id => elements[id] ||= el();
  get("video").play = async () => {};
  const track = { stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const phone = { dataset: { frameId: "1" } };
  const window = { ...el(), boardBuddyPhoneSource: () => phone };
  const document = { ...el(), querySelector: sel => get(sel.replace("#local-", "")) };
  let grant;
  const permission = new Promise(resolve => { grant = () => resolve(stream); });
  const timers = new Map();
  const audio = {}, engine = {}, offered = [], posts = [];
  vm.runInNewContext(script, {
    document, window, AbortSignal,
    setInterval(fn, ms) { timers.set(ms, fn); return ms; },
    clearInterval(ms) { timers.delete(ms); }, setTimeout() {}, clearTimeout() {},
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
