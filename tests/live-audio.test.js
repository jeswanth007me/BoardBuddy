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

function setup(delayPermission = false) {
  const track = { stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  let grant;
  const permission = new Promise(resolve => { grant = () => resolve(stream); });
  class AudioContext {
    sampleRate = 48000;
    currentTime = 2;
    audioWorklet = { addModule() {} };
    resume() {}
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
  const audio = vm.runInNewContext(script("live-audio") + "\nnew LiveAudio()", {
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
  const start = () => audio.start(() => chunks++, () => failures++);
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
