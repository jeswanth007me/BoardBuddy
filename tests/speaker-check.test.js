const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

function fixture() {
  const controls = {};
  const el = () => ({ addEventListener(name, handler) { this[name] = handler; } });
  const get = id => controls[id] ||= el();
  const document = { ...el(), querySelector: get };
  const contexts = [];
  class AudioContext {
    currentTime = 0;
    destination = {};
    state = "suspended";
    sources = [];
    constructor(options) { this.sampleRate = options.sampleRate; contexts.push(this); }
    resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
    createAnalyser() { return { fftSize: 128, getFloatTimeDomainData() {} }; }
    createBuffer(channels, length, rate) {
      assert.equal(channels, 1);
      assert.equal(rate, 24000);
      const data = new Float32Array(length);
      return { duration: length / rate, getChannelData: () => data };
    }
    createBufferSource() {
      const source = {
        connections: [], connect(node) { this.connections.push(node); },
        start(time) { this.time = time; }, stop() { this.stopped = true; }, disconnect() {},
      };
      this.sources.push(source);
      return source;
    }
  }
  const src = ["live-engine", "live-audio", "speaker-check"].map(name =>
    readFileSync(require.resolve("../static/" + name + ".js"), "utf8")).join("\n");
  // No fetch, WebSocket, credentials, microphone or camera APIs available.
  let active;
  const api = vm.runInNewContext(src + "\n;({LiveEngine, LiveAudio, stop: bindSpeakerCheck(current)})", {
    current: () => active, AudioContext, document, window: el(), atob, btoa,
    queueMicrotask, setTimeout, clearTimeout, setInterval, clearInterval });
  async function start() {
    const audio = new api.LiveAudio({ maxQueueMs: 1500 });
    audio.context = new AudioContext({ sampleRate: 48000 });
    await audio.resumeOutput();
    const engine = new api.LiveEngine({ onAudio: bytes => audio.play(bytes) });
    await engine.start("offline");
    active = { ready: true, engine, audio };
    return active;
  }
  return { contexts, document, get, start, stop: api.stop };
}

test("offline checks feed identical non-silent PCM through LiveEngine to the direct destination", async () => {
  const { get, contexts } = fixture();
  for (const [id, rate] of [["#speaker-check", 48000], ["#speaker-reference", 24000]]) {
    await get(id).click();
    const ctx = contexts.at(-1);
    assert.equal(ctx.sampleRate, rate);
    assert.equal(ctx.sources.length, 9);
    for (const [i, source] of ctx.sources.entries()) {
      assert.equal(source.connections[0], ctx.destination);
      assert.ok(Math.abs(source.time - i * .144) < 1e-6);
      const samples = source.buffer.getChannelData(0);
      assert.ok(Math.max(...samples) > .15 && Math.min(...samples) < -.15);
      assert.deepEqual(samples, contexts[0].sources[i].buffer.getChannelData(0));
      source.onended();
    }
    assert.equal(ctx.state, "closed");
    assert.match(get("#speaker-result").textContent, /9 scheduled · 9 ended/);
  }
});

test("hiding Studio cancels all test audio and releases the context", async () => {
  const { get, contexts, document } = fixture();
  await get("#speaker-check").click();
  document.hidden = true;
  document.visibilitychange();
  assert.equal(contexts[0].state, "closed");
  assert.ok(contexts[0].sources.every(source => source.stopped));
  assert.equal(get("#speaker-check").disabled, false);
});

test("active offline check reuses the capture context and engine without closing them", async () => {
  const { get, contexts, start, stop } = fixture();
  const run = await start();
  await get("#speaker-check").click();
  assert.equal(contexts.length, 1);
  assert.equal(run.audio.sources.size, 9);
  for (const source of contexts[0].sources) source.onended();
  assert.match(get("#speaker-result").textContent, /Microphone context.*9 scheduled · 9 ended/);
  assert.equal(run.audio.context.state, "running");
  assert.equal(run.engine.session.ready, true);
  await get("#speaker-reference").click();
  assert.equal(contexts.length, 2);
  stop();
  assert.equal(contexts[1].state, "closed");
  assert.equal(contexts[0].state, "running");
  run.muted = true;
  await get("#speaker-check").click();
  assert.equal(run.audio.sources.size, 0);
  assert.match(get("#speaker-result").textContent, /enable Speaker/);
  run.engine.stop();
  run.audio.stop();
});
