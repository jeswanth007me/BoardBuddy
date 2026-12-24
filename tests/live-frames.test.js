const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = ["live-frames", "live-engine"].map(name =>
  fs.readFileSync(require.resolve("../static/" + name + ".js"), "utf8")).join("\n");

// Structural fixture for the marker filter, not a picture or a browser JPEG decoder.
function jpeg(id, metadata = []) {
  return Uint8Array.of(255,216, ...metadata, 255,192,0,11,8,0,1,0,1,1,1,17,0,
    255,218,0,8,1,1,0,0,63,0, id,255,0,255,217);
}
const image = id => ({ id, videoWidth: 960, videoHeight: 640 });
const drain = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  let now = 0;
  const timers = new Map(), draws = [], encoders = [], frames = [];
  const peer = { bufferedAmount: 0, open(receive) { receive({ setupComplete: {} }); }, close() {} };
  const document = {createElement() {
    const canvas = {
      getContext() { return { drawImage(src, x, y, w, h) {
        draws.push([src.id, w, h]);
      } }; },
      toBlob(done) { encoders.push(done); },
    };
    return canvas;
  }};
  const { LiveEngine, isLiveJpeg, encodeLiveFrame } = vm.runInNewContext(
    source + "\n({LiveEngine,isLiveJpeg,encodeLiveFrame})", {
      document, Blob, Uint8Array, btoa, atob, queueMicrotask,
      GeminiLiveTransport: class { constructor() { return peer; } },
      performance: {now: () => now},
      setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
      clearTimeout(fn) { timers.delete(fn); },
    });
  const engine = new LiveEngine({ onFrame: blob => frames.push(blob), onInterrupt() {} });
  return {
    engine, draws, timers, encoders, frames, isLiveJpeg, encodeLiveFrame,
    tick(ms = 0) {
      now += ms;
      for (const [fn, due] of [...timers]) {
        if (due <= now) { timers.delete(fn); fn(); }
      }
    },
    async finish(id, metadata) {
      encoders.shift()(new Blob([jpeg(id, metadata)], { type: "image/jpeg" }));
      await drain();
    },
  };
}

test("offline JPEG redraw scales pixels and removes APP/COM metadata", async () => {
  const f = fixture();
  const metadata = [224,225,226,237,254].flatMap(code => [255,code,0,4,65,66]);
  assert.equal(f.isLiveJpeg(jpeg(2, metadata)), false);
  const encoded = f.encodeLiveFrame(image(2));
  await f.finish(2, metadata);
  const clean = new Uint8Array(await (await encoded).arrayBuffer());
  assert.deepEqual(clean, jpeg(2));
  assert.ok(f.isLiveJpeg(clean));
  assert.deepEqual(f.draws, [[2,480,320]]);
  const large = jpeg(3);
  large[9] = 2;
  for (const bad of [large, new Uint8Array(131073), jpeg(2).slice(0,-1), Uint8Array.of(...clean, 42),
    jpeg(2, [255,225,0,1]), Uint8Array.of(255,216,255,217)]) assert.equal(f.isLiveJpeg(bad), false);
});

test("consent gates selection, keeps only the latest waiting frame and caps delivery at 1 FPS", async () => {
  const f = fixture(), e = f.engine;
  assert.equal(e.allowFrames(), false);
  await e.start("mock");
  assert.equal(e.offerFrame(image(1)), false);
  assert.ok(e.allowFrames());
  e.offerFrame(image(1));
  e.offerFrame(image(2));
  f.tick();
  e.offerFrame(image(3));
  f.tick(1500);
  assert.equal(f.encoders.length, 1);
  await f.finish(2);
  assert.equal(f.frames.length, 1);
  e.offerFrame(image(4));
  f.tick(999);
  assert.equal(f.draws.length, 1);
  f.tick(1);
  assert.equal(f.draws[1][0], 4);
  await f.finish(4);
  assert.equal(f.frames.length, 2);
  e.stop();
  assert.equal(f.timers.size, 0);
});

test("revocation and session changes invalidate both delayed and encoding frames", async () => {
  const f = fixture(), e = f.engine;
  await e.start("mock");
  e.allowFrames();
  e.offerFrame(image(1));
  f.tick();
  e.offerFrame(image(2));
  e.revokeFrames();
  assert.equal(e.offerFrame(image(2)), false);
  e.allowFrames();
  e.offerFrame(image(3));
  await f.finish(1);
  f.tick(999);
  assert.equal(f.draws.length, 1);
  f.tick(1);
  e.stop();
  await e.start("mock");
  assert.equal(e.offerFrame(image(4)), false);
  e.allowFrames();
  await f.finish(3);
  assert.equal(f.frames.length, 0);
  e.offerFrame(image(5));
  e.revokeFrames();
  f.tick(5000);
  assert.equal(f.draws.length, 2);
  e.stop();
});

test("audio and interruption continue during visual congestion and encoding", async () => {
  const f = fixture(), e = f.engine;
  let interrupted = 0;
  e.onInterrupt = () => interrupted++;
  await e.start("mock");
  const peer = e.session.transport, sent = [];
  peer.send = msg => sent.push(msg);
  e.allowFrames();
  peer.bufferedAmount = 100;
  e.offerFrame(image(1));
  f.tick();
  assert.equal(f.draws.length, 0);
  assert.ok(e.sendAudio(Uint8Array.of(1,2)));
  peer.bufferedAmount = 0;
  e.offerFrame(image(2));
  f.tick();
  peer.receive({ serverContent: { interrupted: true } });
  assert.equal(interrupted, 1);
  assert.ok(e.sendAudio(Uint8Array.of(3,4)));
  peer.bufferedAmount = 1;
  await f.finish(2);
  assert.equal(f.frames.length, 0);
  assert.deepEqual(sent.map(msg => Object.keys(msg.realtimeInput)), [["audio"], ["audio"]]);
  e.stop();
});

test("provider options cannot enable camera delivery", async () => {
  const f = fixture();
  await f.engine.start("model", {});
  assert.equal(f.engine.allowFrames(), false);
  assert.equal(f.engine.offerFrame(image(3)), false);
  assert.equal(f.draws.length, 0);
  f.engine.stop();
});

test("a video with dimensions but no current pixels is never sampled", async () => {
  const f = fixture();
  await assert.rejects(f.encodeLiveFrame({ ...image(3), readyState: 1 }), /Frame unavailable/);
  assert.equal(f.draws.length, 0);
});

test("Relay image events share the local mock with audio only during camera consent", async () => {
  const f = fixture(), engine = f.engine;
  await engine.start("mock");
  const kinds = [];
  engine.session.transport.send = event => {
    if (event.type === "image") {
      assert.equal(event.mimeType, "image/jpeg");
      assert.ok(event.data instanceof Blob);
      kinds.push("image");
    } else if (event.realtimeInput.audio) kinds.push("audio");
  };
  engine.allowFrames();
  engine.offerFrame(image(1));
  f.tick();
  engine.sendAudio(Uint8Array.of(1, 2));
  await f.finish(1);
  engine.offerFrame(image(2));
  f.tick(1000);
  engine.revokeFrames();
  await f.finish(2);
  engine.sendAudio(Uint8Array.of(3, 4));
  assert.deepEqual(kinds, ["audio", "image", "audio"]);
  engine.stop();
});

test("Studio serializes a single Gemini conversation locally with no WebSocket", async () => {
  const messages = [], played = [];
  const ctx = vm.createContext({ document: {}, Blob, Uint8Array, btoa, atob, queueMicrotask,
    setTimeout, clearTimeout, performance, TextDecoder });
  vm.runInContext(source, ctx);
  vm.runInContext(fs.readFileSync(require.resolve("../static/live-transport.js"), "utf8"), ctx);
  const { LiveEngine, StudioLoopback } = vm.runInContext("({ LiveEngine, StudioLoopback })", ctx);
  const original = StudioLoopback.prototype.send;
  let peer;
  StudioLoopback.prototype.send = function(json) {
    peer = this;
    messages.push(JSON.parse(json));
    original.call(this, json);
  };
  const engine = new LiveEngine({ onAudio: bytes => played.push(bytes), onInterrupt: () => played.push("cut") });
  engine.createTransport = () => LiveEngine.studioTransport(engine, "voice fixture");
  await engine.start("mock");
  assert.equal(messages[0].setup.systemInstruction.parts[0].text, "voice fixture");
  const lesson = { stage: "inventory", text: "[stage changed to inventory]" };
  assert.ok(engine.updateLesson(lesson));
  assert.ok(engine.updateLesson(lesson));
  assert.equal(engine.updateLesson({ ...lesson, stage: "bogus" }), false);
  assert.equal(engine.sendAudio(Uint8Array.of(1, 2)), true);
  engine.session.transport.send({ type: "image", bytes: jpeg(9), mimeType: "image/jpeg" });
  engine.session.transport.send({ type: "image", bytes: jpeg(9,[255,225,0,3,1]), mimeType: "image/jpeg" });
  assert.ok(engine.updateLesson({ stage: "wiring", text: "[stage changed to wiring]" }));
  assert.deepEqual(messages.slice(1).map(m => Object.keys(m.realtimeInput)[0]), ["text","audio","video","text"]);
  assert.equal(messages[3].realtimeInput.video.data, Buffer.from(jpeg(9)).toString("base64"));
  const reply = content => peer.onmessage({ data: JSON.stringify({ serverContent: content }) });
  const modelTurn = { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AQI=" } }] };
  reply({ modelTurn });
  reply({ interrupted: true });
  reply({ modelTurn, turnComplete: true });
  assert.deepEqual(played, [Uint8Array.of(1,2), "cut"]);
  engine.stop();
  assert.equal(peer.onmessage, null);
  assert.equal(engine.updateLesson(lesson), false);
});

// Relay tests/test_resilience.py cooldown and success reset, using a fake clock.
test("failed encodes pause only video until a fresh offer after cooldown", async () => {
  const f = fixture(), e = f.engine;
  await e.start();
  e.allowFrames();
  for (let i = 0; i < 3; i++) {
    assert.ok(e.offerFrame(image(i)));
    f.tick(1000);
    f.encoders.shift()(null);
    await drain();
  }
  assert.equal(e.offerFrame(image(4)), false);
  assert.equal(e.sendAudio(Uint8Array.of(1,2)), true);
  f.tick(5000);
  assert.equal(f.encoders.length, 0);
  assert.ok(e.offerFrame(image(5)));
  f.tick();
  await f.finish(5);
  assert.equal(f.frames.length, 1);
  assert.ok(e.offerFrame(image(6)));
  e.stop();
});
