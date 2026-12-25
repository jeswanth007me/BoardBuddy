const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const script = name => readFileSync(require.resolve("../static/" + name + ".js"), "utf8");

test("worklet encodes 20 ms PCM16 LE across blocks and bounds unacknowledged frames", () => {
  const frames = [];
  let Processor;
  vm.runInNewContext(script("live-worklet"), {
    AudioWorkletProcessor: class { port = { postMessage: bytes => frames.push(bytes.slice(0)) }; },
    registerProcessor: (_, ctor) => { Processor = ctor; },
  });
  const mic = new Processor();
  const send = (size, sample) => mic.process([[new Float32Array(size).fill(sample)]]);
  send(2, -1);
  send(1, -1);
  send(3, 1);
  send(954, 0.5);
  assert.equal(frames[0].byteLength, 640);
  assert.deepEqual([...new Uint8Array(frames[0], 0, 6)], [0, 128, 255, 127, 0, 64]);
  send(960 * 8, 0);
  assert.equal(frames.length, 4);
  mic.port.onmessage();
  send(960, 0);
  assert.equal(frames.length, 5);
});

function setup(delayPermission = false, options = {}) {
  const track = { stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  let grant;
  const permission = new Promise(resolve => { grant = () => resolve(stream); });
  class AudioContext {
    state = options.initialState || "running";
    sampleRate = 48000;
    currentTime = 2;
    audioWorklet = { addModule() {} };
    resume() { options.resume?.(this); }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createBuffer(_, count, rate) {
      assert.equal(rate, 24000);
      const data = new Float32Array(count);
      return { duration: count / rate, getChannelData: () => data };
    }
    createBufferSource() {
      return { start(t) { this.time = t; }, stop() { this.stopped = true; }, connect() {}, disconnect() {} };
    }
    async close() { this.closed = true; }
  }
  class AudioWorkletNode {
    port = { close() {}, postMessage() {} };
    disconnect() {}
  }
  const audio = vm.runInNewContext(script("live-audio") + "\nnew LiveAudio(options)", {
    options, setTimeout, clearTimeout,
    AudioContext, AudioWorkletNode, Uint8Array, window: { isSecureContext: true, AudioContext, AudioWorkletNode },
    navigator: { mediaDevices: { getUserMedia(opts) {
      assert.equal(opts.video, false);
      return delayPermission ? permission : stream;
    } } },
  });
  return { audio, track, grant };
}

test("playback schedules immediately, caps at one second, and cancels on interruption", async () => {
  const { audio } = setup();
  await audio.start();
  const chunk = new Uint8Array(24000);
  chunk[1] = 128;
  assert.equal(audio.play(chunk), true);
  assert.equal(audio.play(chunk), true);
  assert.equal(audio.play(chunk), false);
  const sources = [...audio.sources];
  assert.equal(sources[0].buffer.getChannelData(0)[0], -1);
  assert.deepEqual(sources.map(s => s.time), [2, 2.5]);
  audio.interrupt();
  assert.ok(sources.every(s => s.stopped));
  assert.equal(audio.sources.size, 0);
  assert.equal(audio.play(chunk), true);
  assert.equal([...audio.sources][0].time, 2);
  audio.stop();
  assert.equal(audio.play(chunk), false);
});

test("permission granted after revocation immediately stops the late stream", async () => {
  const { audio, track, grant } = setup(true);
  const pending = audio.start();
  await new Promise(resolve => setImmediate(resolve));
  audio.stop();
  grant();
  await pending;
  assert.ok(track.stopped);
  assert.equal(audio.context, null);
});

test("processor failure closes mic and context, suppressing late messages", async () => {
  const { audio, track } = setup();
  let chunks = 0, failures = 0;
  await audio.start(() => chunks++, () => failures++);
  const { context, node } = audio;
  node.port.onmessage({ data: new ArrayBuffer(640) });
  node.onprocessorerror();
  node.port.onmessage({ data: new ArrayBuffer(640) });
  assert.equal(chunks, 1);
  assert.equal(failures, 1);
  assert.ok(track.stopped && context.closed);
});

test("microphone loss cancels queued playback and isolates a restarted worklet", async () => {
  const { audio, track } = setup();
  let failures = 0, chunks = 0;
  const start = () => audio.start(() => chunks++, cancelled => {
    assert.equal(cancelled, 1);
    failures++;
  });
  await start();
  const { node, context } = audio;
  const message = { data: new ArrayBuffer(640) };
  const replies = [];
  node.port.postMessage = value => replies.push(value);
  node.port.onmessage(message);
  assert.deepEqual(replies, ["ack"]);
  assert.ok(audio.play(new Uint8Array(4800)));
  assert.ok(audio.play(new Uint8Array(4800)));
  const [finished, queued] = audio.sources;
  finished.onended();
  assert.equal(audio.sources.size, 1);
  track.onended();
  assert.ok(track.stopped && context.closed && queued.stopped);
  assert.equal(audio.sources.size, 0);
  assert.equal(audio.nextTime, 0);
  await start();
  node.port.onmessage(message);
  node.onprocessorerror();
  assert.deepEqual(replies, ["ack"]);
  assert.equal(failures, 1);
  assert.equal(chunks, 1);
  audio.node.port.onmessage(message);
  assert.equal(chunks, 2);
  audio.stop();
});

test("burst headroom schedules immediately, with a hard upper limit and recovery", async () => {
  for (const maxQueueMs of [1500, 9000]) {
    const { audio } = setup(false, { maxQueueMs });
    await audio.start();
    const chunk = new Uint8Array(4800);
    for (let i = 0; i < 15; i++) assert.ok(audio.play(chunk));
    assert.equal([...audio.sources][0].time, 2);
    assert.equal(audio.play(chunk), false);
    assert.equal(audio.lastReject, "overflow");
    audio.context.currentTime += 0.1;
    assert.ok(audio.play(chunk));
    assert.equal(audio.lastReject, null);
    assert.equal(audio.stop(), 15);
    assert.equal(audio.play(chunk), false);
    assert.equal(audio.lastReject, "stale");
  }
});

test("source limit recovers even with delayed ended events", async () => {
  const { audio } = setup();
  await audio.start();
  const chunk = new Uint8Array(480);
  for (let i = 0; i < 64; i++) assert.ok(audio.play(chunk));
  assert.equal(audio.play(chunk), false);
  assert.equal(audio.lastReject, "sourceLimit");
  audio.context.currentTime = 3;
  assert.ok(audio.play(chunk));
  assert.equal(audio.sources.size, 1);
  assert.equal(audio.interrupt(), 1);
  assert.equal(audio.interrupt(), 0);
  audio.stop();
});

test("interruption clears pending speech, ignores late callbacks and keeps capturing", async () => {
  const { audio, track } = setup();
  let frames = 0;
  await audio.start(() => frames++);
  const mic = () => audio.node.port.onmessage({ data: new ArrayBuffer(640) });
  const chunk = new Uint8Array(4800);
  mic();
  for (let i = 0; i < 3; i++) assert.ok(audio.play(chunk));
  const [elapsed, playing, pending] = audio.sources;
  const late = pending.onended;
  audio.context.currentTime = 2.15;
  assert.equal(audio.interrupt(), 2);
  assert.ok(!elapsed.stopped && playing.stopped && pending.stopped);
  mic();
  assert.ok(audio.play(chunk));
  late();
  assert.equal(audio.sources.size, 1);
  assert.equal([...audio.sources][0].time, 2.15);
  assert.equal(frames, 2);
  assert.ok(!track.stopped);
  assert.equal(audio.stop(), 1);
  assert.ok(track.stopped);
});

test("invalid PCM and Web Audio failures are distinct and leave no phantom queue", async () => {
  const { audio, track } = setup();
  await audio.start();
  assert.equal(audio.play(new Uint8Array(3)), false);
  assert.equal(audio.lastReject, "invalid");
  const create = audio.context.createBufferSource;
  const failed = create();
  failed.start = () => { throw Error("synthetic failure"); };
  failed.disconnect = () => { failed.detached = true; };
  audio.context.createBufferSource = () => failed;
  const chunk = new Uint8Array(4800);
  assert.equal(audio.play(chunk), false);
  assert.equal(audio.lastReject, "scheduleError");
  assert.ok(failed.detached && !track.stopped);
  assert.equal(audio.sources.size, 0);
  assert.equal(audio.nextTime, 0);
  audio.context.createBufferSource = create;
  assert.ok(audio.play(chunk));
  assert.equal(audio.lastReject, null);
  audio.stop();
});

test("ten 100 ms chunks fit the default queue exactly, one more sample overflows", async () => {
  const { audio } = setup();
  await audio.start();
  assert.equal(audio.context.currentTime, 2);
  for (let i = 0; i < 10; i++) assert.ok(audio.play(new Uint8Array(4800)));
  assert.equal(audio.play(new Uint8Array(2)), false);
  assert.equal(audio.lastReject, "overflow");
  audio.context.currentTime = 3;
  assert.equal(audio.stop(), 0);
});

test("synthetic 37-chunk trace isolates burst pressure from normal pacing", async () => {
  // Counterexample based on aggregate counts only. No recorded PCM or original arrival times.
  for (const [maxQueueMs, burst, expected] of [[1000, 11, 3], [1000, 1, 0], [1500, 11, 0]]) {
    const { audio } = setup(false, { maxQueueMs });
    await audio.start();
    const chunk = new Uint8Array(6000); // 125 ms
    let drops = 0;
    for (let i = 0; i < 37; i++) {
      if (i >= burst) audio.context.currentTime += 0.125;
      if (!audio.play(chunk)) {
        assert.equal(audio.lastReject, "overflow");
        drops++;
      }
    }
    assert.equal(drops, expected);
    assert.equal([...audio.sources][0].time, 2);
    audio.stop();
  }
});

test("mic worklet keeps sending during playback, interruption and a new response", async () => {
  const { audio, track } = setup();
  const Engine = vm.runInNewContext(script("live-engine") + "\nLiveEngine",
    { Uint8Array, atob, btoa, setTimeout, clearTimeout });
  let sent = 0, stale = 0;
  const peer = {
    bufferedAmount: 0,
    open(receive) { this.receive = receive; },
    send(message) {
      if (message.setup) return this.receive({ setupComplete: {} });
      assert.deepEqual(Object.keys(message.realtimeInput), ["audio"]);
      assert.equal(message.realtimeInput.audio.mimeType, "audio/pcm;rate=16000");
      sent++;
    },
    close() {},
  };
  const engine = new Engine({
    createTransport: () => peer, onAudio: bytes => assert.ok(audio.play(bytes)),
    onInterrupt: () => audio.interrupt(), onStale: () => stale++,
    onDisconnect: () => assert.fail("unexpected disconnect"),
  });
  await audio.start(bytes => assert.ok(engine.sendAudio(bytes)), () => assert.fail("mic failure"),
    () => engine.start("mock"));
  const frame = audio.node.port.onmessage;
  const send = () => frame({ data: new ArrayBuffer(640) });
  const reply = { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AQI=" } }] } };
  peer.receive({ serverContent: reply });
  const first = [...audio.sources][0];
  send();
  peer.receive({ serverContent: { interrupted: true } });
  assert.ok(first.stopped);
  send();
  peer.receive({ serverContent: { ...reply, turnComplete: true } });
  assert.equal(stale, 1);
  assert.equal(audio.sources.size, 0);
  peer.receive({ serverContent: reply });
  assert.equal(audio.sources.size, 1);
  send();
  assert.ok(!track.stopped);
  engine.stop();
  audio.stop();
  send();
  assert.equal(sent, 3);
});

test("only natural completion of the last queued source signals playback drain", async () => {
  const { audio } = setup();
  let drained = 0;
  audio.onDrain = () => drained++;
  await audio.start();
  const pcm = new Uint8Array(4800);
  audio.play(pcm);
  audio.play(pcm);
  const [first, last] = audio.sources;
  first.onended();
  assert.equal(drained, 0);
  last.onended();
  assert.equal(drained, 1);
  audio.play(pcm);
  const late = [...audio.sources][0].onended;
  audio.interrupt();
  late();
  assert.equal(drained, 1);
  audio.stop();
});

test("Start resumes in the gesture and blocks authorization if still suspended", async () => {
  const events = [];
  const { audio } = setup(false, { initialState: "suspended", resume: () => events.push("resume") });
  const pending = audio.start(null, null, () => events.push("authorize"));
  assert.deepEqual(events, ["resume"]);
  await assert.rejects(pending, /Playback blocked/);
  assert.deepEqual(events, ["resume"]);
  assert.equal(audio.context, null);
});

test("context interruption discards queued voice and resume accepts only fresh PCM", async () => {
  const { audio } = setup(false, { resume(ctx) { ctx.state = "running"; } });
  await audio.start();
  const pcm = Uint8Array.of(0, 64);
  assert.ok(audio.play(pcm));
  const first = [...audio.sources][0];
  audio.context.state = "interrupted";
  audio.context.onstatechange();
  assert.ok(first.stopped);
  assert.equal(audio.play(pcm), false);
  assert.equal(audio.lastReject, "blocked");
  assert.ok(await audio.resumeOutput());
  assert.ok(audio.play(pcm));
  assert.equal(audio.sources.size, 1);
  audio.stop();
});
