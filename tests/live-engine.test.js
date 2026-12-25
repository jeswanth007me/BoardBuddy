const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");

const source = readFileSync(require.resolve("../static/live-engine.js"), "utf8");
const LiveEngine = vm.runInNewContext(source + "\nLiveEngine", {
  Uint8Array, atob, btoa, setTimeout, clearTimeout, queueMicrotask,
});
const pcm = Uint8Array.of(1, 2);
const part = { inlineData: { mimeType: "audio/pcm;rate=24000", data: "AQI=" } };
const reply = { serverContent: { modelTurn: { parts: [part] } } };

function fixture() {
  const events = [];
  const sent = [];
  const transport = {
    bufferedAmount: 0,
    open(receive, fail) { this.receive = receive; this.fail = fail; },
    send(message) { sent.push(JSON.stringify(message)); },
    close() { events.push("close"); },
  };
  const engine = new LiveEngine({
    createTransport: () => transport,
    onAudio: bytes => events.push(bytes),
    onInterrupt: () => events.push("interrupt"),
    onDisconnect: () => events.push("disconnect"),
  });
  return { engine, events, sent, transport };
}

test("default mock completes setup offline and stores no audio", async () => {
  const engine = new LiveEngine({});
  await engine.start();
  assert.equal(engine.sendAudio(pcm), true);
  assert.equal(JSON.stringify(engine).includes("AQI="), false);
  engine.stop();
  assert.equal(engine.sendAudio(pcm), false);
});

test("Live setup gates input, drops congestion and delivers incremental audio and interruption", async () => {
  const { engine, events, sent, transport } = fixture();
  const ready = engine.start("mock");
  assert.equal(engine.sendAudio(pcm), false);
  const { setup } = JSON.parse(sent[0]);
  assert.equal(setup.model, "models/mock");
  assert.match(setup.systemInstruction.parts[0].text, /Never give assembly/);
  assert.deepEqual(setup.generationConfig, { responseModalities: ["AUDIO"] });
  transport.receive({ setupComplete: {} });
  await ready;
  transport.bufferedAmount = 8192;
  assert.equal(engine.sendAudio(pcm), false);
  transport.bufferedAmount = 0;
  assert.equal(engine.sendAudio(new Uint8Array(3202)), false);
  assert.equal(engine.sendAudio(pcm), true);
  assert.deepEqual(JSON.parse(sent[1]), {
    realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: "AQI=" } },
  });
  transport.receive(reply);
  transport.receive({ serverContent: { interrupted: true, ...reply.serverContent } });
  engine.stop();
  engine.stop();
  transport.receive(reply);
  assert.deepEqual(events, [pcm, "interrupt", "close"]);
});

test("failed handshake rejects safely and reconnect isolates stale transport callbacks", async () => {
  const { engine, events, transport } = fixture();
  const first = engine.start("mock");
  const stale = transport.receive;
  transport.fail(new Error("sensitive provider details"));
  await assert.rejects(first, { message: "Live setup ended" });
  const second = engine.start("mock");
  transport.receive({ setupComplete: {} });
  await second;
  stale(reply);
  transport.receive({ goAway: {} });
  transport.fail();
  assert.equal(engine.sendAudio(pcm), false);
  assert.deepEqual(events, ["close", "close", "disconnect"]);
});

test("stopping pending setup rejects and malformed PCM tears down the next connection", async () => {
  const { engine, transport, events } = fixture();
  const first = engine.start("mock");
  engine.stop();
  await assert.rejects(first);
  const second = engine.start("mock");
  transport.receive({ setupComplete: {} });
  await second;
  transport.receive({ serverContent: { modelTurn: { parts: [
    { inlineData: { ...part.inlineData, data: "AA==" } },
  ] } } });
  assert.deepEqual(events, ["close", "close", "disconnect"]);
});

test("one session preserves simulated context across turns and resets it on restart", async () => {
  // The fake peer stores a numeric marker on its connection. No client history is replayed.
  const { engine, events, transport, sent } = fixture();
  let setups = 0;
  const record = transport.send;
  transport.send = message => {
    record(message);
    if (message.setup) {
      setups++;
      transport.marker = 0;
      transport.receive({ setupComplete: {} });
      return;
    }
    assert.deepEqual(Object.keys(message.realtimeInput), ["audio"]);
    const marker = atob(message.realtimeInput.audio.data).charCodeAt(0);
    if (marker) transport.marker = marker;
    transport.receive({ serverContent: { modelTurn: { parts: [{ inlineData: {
      mimeType: "audio/pcm;rate=24000", data: btoa(String.fromCharCode(transport.marker, 0)),
    } }] }, turnComplete: true } });
  };
  const store = Uint8Array.of(7, 0);
  const recall = Uint8Array.of(0, 0);
  await engine.start("mock");
  assert.ok(engine.sendAudio(store));
  transport.receive({ serverContent: { interrupted: true, turnComplete: true } });
  assert.ok(engine.sendAudio(recall));
  assert.ok(engine.sendAudio(recall));
  assert.equal(setups, 1);
  assert.equal(sent.length, 4);
  assert.deepEqual(events, [store, "interrupt", store, store]);
  const old = transport.receive;
  engine.stop();
  await engine.start("mock");
  old(reply);
  assert.ok(engine.sendAudio(recall));
  assert.equal(setups, 2);
  assert.deepEqual(events.slice(4), ["close", recall]);
  engine.stop();
});

test("non-audio parts and input congestion do not block speech or replay skipped frames", async () => {
  const { engine, events, transport, sent } = fixture();
  const ready = engine.start("mock");
  transport.receive({ setupComplete: {} });
  await ready;
  transport.bufferedAmount = 8192;
  assert.equal(engine.sendAudio(Uint8Array.of(9, 9)), false);
  transport.receive({ serverContent: { modelTurn: { parts: [
    { text: "metadata" }, { inlineData: { mimeType: "image/jpeg", data: "ignored" } }, part,
  ] } } });
  assert.deepEqual(events, [pcm]);
  transport.bufferedAmount = 0;
  assert.ok(engine.sendAudio(pcm));
  assert.equal(sent.length, 2);
  assert.deepEqual(JSON.parse(sent[1]), { realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: "AQI=" } } });
  engine.stop();
});

test("Relay-style audio fields preserve PCM validation and interruption suppression", async () => {
  const { engine, events, transport } = fixture();
  const ready = engine.start("mock");
  transport.receive({ setupComplete: {} });
  await ready;
  const parts = [
    { inline_data: { mime_type: "image/jpeg", data: "ignored" } },
    { inline_data: { mime_type: "audio/pcm;rate=24000", data: "AQI=" } },
  ];
  transport.receive({ serverContent: { modelTurn: { parts } } });
  transport.receive({ serverContent: { interrupted: true, modelTurn: { parts } } });
  assert.deepEqual(events, [pcm, "interrupt"]);
  engine.stop();
});

test("equivalent PCM headers play while unsupported rates are counted and skipped", async () => {
  const { engine, events, transport } = fixture();
  engine.onUnsupportedAudio = () => events.push("unsupported");
  const ready = engine.start("mock");
  transport.receive({ setupComplete: {} });
  await ready;
  const parts = ["Audio/PCM; rate = 24000", "audio/pcm;rate=16000", "audio/mpeg"]
    .map(mimeType => ({ inlineData: { mimeType, data: "AQI=" } }));
  transport.receive({ serverContent: { modelTurn: { parts } } });
  assert.deepEqual(events, [pcm, "unsupported", "unsupported"]);
  engine.stop();
});
