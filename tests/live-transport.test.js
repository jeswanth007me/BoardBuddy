const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const source = ["transport", "engine", "frames"].map(name =>
  readFileSync(require.resolve("../static/live-" + name + ".js"), "utf8")).join("\n");
const model = "gemini-4-live";
const options = {
  token: "auth_tokens/fixture+test",
  setup: { model: "models/" + model, generationConfig: { responseModalities: ["AUDIO"] },
    realtimeInputConfig: { automaticActivityDetection: { disabled: false } },
    sessionResumption: {}, contextWindowCompression: { slidingWindow: {} } },
};
const pcm = Uint8Array.of(1, 2);

function fixture() {
  const sockets = [], events = [], timers = new Map();
  let now = 0;
  class WebSocket {
    sent = [];
    bufferedAmount = 0;
    constructor(url) { this.url = url; sockets.push(this); }
    send(json) { this.sent.push(JSON.parse(json)); }
    receive(data) { this.onmessage({ data: JSON.stringify(data) }); }
    ready() { this.onopen(); this.receive({ setupComplete: {} }); }
    close() { this.closed = true; }
  }
  const Engine = vm.runInNewContext(source + "\nLiveEngine", {
    WebSocket, TextDecoder, Uint8Array, atob, btoa, performance: { now: () => ++now },
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; }, clearTimeout(fn) { timers.delete(fn); },
  });
  const engine = new Engine({
    onAudio: bytes => events.push(bytes), onDisconnect: reason => events.push(reason),
    onStatus: state => events.push(state), onMetric: name => events.push(name),
    onInterrupt: () => events.push("cancel"),
  });
  return { engine, sockets, events, timers, advance(ms) { now += ms; } };
}

test("constrained ephemeral socket defers audio until setup and instruments binary replies", async () => {
  const { engine, sockets, events } = fixture();
  await assert.rejects(engine.start(model, { ...options, token: "permanent" }), /auth/);
  await assert.rejects(engine.start("other", options), /auth/);
  assert.equal(sockets.length, 0);
  const pending = engine.start(model, options);
  const socket = sockets[0];
  assert.match(socket.url, /v1beta\.GenerativeService\.BidiGenerateContentConstrained\?access_token=auth_tokens%2Ffixture%2Btest$/);
  assert.equal(engine.sendAudio(pcm), false);
  socket.ready();
  await pending;
  assert.deepEqual(socket.sent, [{ setup: options.setup }]);
  assert.equal(engine.sendAudio(pcm), true);
  assert.deepEqual(socket.sent[1], { realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: "AQI=" } } });
  const part = { inlineData: { mimeType: "audio/pcm;rate=24000", data: "AQI=" } };
  socket.onmessage({ data: new TextEncoder().encode(JSON.stringify({ serverContent: { modelTurn: { parts: [part] } } })).buffer });
  socket.receive({ serverContent: { interrupted: true } });
  assert.deepEqual(events, ["setup", "connected", pcm, "firstAudio", "cancel", "interruption"]);
  engine.stop();
  assert.ok(socket.closed);
});

test("resume once with latest handle, no stale audio, no model switch", async () => {
  const { engine, sockets, timers, events } = fixture();
  const pending = engine.start(model, options);
  sockets[0].ready();
  await pending;
  const update = { sessionResumptionUpdate: { resumable: true, newHandle: "fixture" } };
  sockets[0].receive(update);
  sockets[0].receive({ goAway: {} });
  assert.equal(engine.sendAudio(pcm), false);
  assert.equal(events.at(-1), "reconnecting");
  const [[resume, delay]] = timers;
  assert.equal(delay, 750);
  resume();
  sockets[1].ready();
  assert.deepEqual(sockets[1].sent, [{ setup: { ...options.setup, sessionResumption: { handle: "fixture" } } }]);
  sockets[1].receive(update);
  sockets[1].onclose({ code: 1006 });
  assert.equal(events.at(-1), "connection");
  assert.equal(timers.size, 0);
});

test("quota and auth fail closed without retry or raw error disclosure", async () => {
  for (const [code, reason, expected] of [[1011, "quota secret", "quota"], [1008, "secret", "auth"]]) {
    const { engine, sockets, timers, events } = fixture();
    const pending = engine.start(model, options);
    sockets[0].onclose({ code, reason });
    await assert.rejects(pending, { message: expected });
    assert.equal(timers.size, 0);
    assert.deepEqual(events, []);
  }
});

test("stop during reconnect cancels pending socket", async () => {
  const { engine, sockets, timers } = fixture();
  const pending = engine.start(model, options);
  sockets[0].ready();
  await pending;
  sockets[0].receive({ sessionResumptionUpdate: { resumable: true, newHandle: "fixture" } });
  sockets[0].onclose({ code: 1006 });
  assert.equal(timers.size, 1);
  engine.stop();
  assert.equal(timers.size, 0);
});

test("non-resumable grant disconnects even with an unsolicited handle", async () => {
  for (const end of [s => s.receive({ goAway: {} }), s => s.onclose({ code: 1006 })]) {
    const { engine, sockets, timers, events } = fixture();
    const setup = { ...options.setup };
    delete setup.sessionResumption;
    const pending = engine.start(model, { ...options, setup });
    sockets[0].ready();
    await pending;
    sockets[0].receive({ sessionResumptionUpdate: { resumable: true, newHandle: "fixture" } });
    end(sockets[0]);
    assert.equal(events.at(-1), "connection");
    assert.equal(timers.size, 0);
    assert.equal(sockets.length, 1);
  }
});

test("interrupted tail cannot play or supply firstAudio; mic continues on the same socket", async () => {
  const { engine, sockets, events } = fixture();
  const pending = engine.start(model, options);
  const socket = sockets[0];
  socket.ready();
  await pending;
  let stale = 0;
  engine.onStale = () => stale++;
  const modelTurn = { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AQI=" } }] };
  assert.ok(engine.sendAudio(pcm));
  socket.receive({ serverContent: { interrupted: true, modelTurn } });
  assert.ok(engine.sendAudio(pcm));
  socket.receive({ serverContent: { interrupted: true } });
  socket.receive({ serverContent: { modelTurn } });
  socket.receive({ serverContent: { turnComplete: true, modelTurn } });
  assert.equal(stale, 3);
  assert.deepEqual(events, ["setup", "connected", "cancel", "interruption"]);
  socket.receive({ serverContent: { modelTurn, turnComplete: true } });
  assert.deepEqual(events.slice(-2), [pcm, "firstAudio"]);
  assert.equal(sockets.length, 1);
  assert.equal(socket.sent.length, 3);
  engine.stop();
});

test("private grant multiplexes valid JPEG and PCM on one socket with revocation and rate checks", async () => {
  const { engine, sockets, advance } = fixture();
  const jpeg = Uint8Array.of(255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,
    255,218,0,8,1,1,0,0,63,0, 9,255,0,255,217);
  let consent = true;
  const av = { ...options, video: true, videoAllowed: () => consent };
  await assert.rejects(engine.start(model, av), /auth/);
  av.setup = { ...options.setup, sessionResumption: undefined };
  const ready = engine.start(model, av);
  sockets[0].ready();
  await ready;
  const socket = sockets[0], transport = engine.session.transport;
  assert.equal(transport.sendVideo(pcm), false);
  assert.ok(transport.sendVideo(jpeg));
  assert.equal(transport.sendVideo(jpeg), false);
  assert.ok(engine.sendAudio(pcm));
  advance(1000);
  socket.bufferedAmount = 1;
  assert.equal(transport.sendVideo(jpeg), false);
  socket.bufferedAmount = 0;
  assert.ok(transport.sendVideo(jpeg));
  advance(1000);
  consent = false;
  assert.equal(transport.sendVideo(jpeg), false);
  assert.deepEqual(socket.sent.slice(1).map(m => Object.keys(m.realtimeInput)[0]), ["video","audio","video"]);
  assert.equal(socket.sent[1].realtimeInput.video.data, Buffer.from(jpeg).toString("base64"));
  engine.stop();
  assert.equal(transport.sendVideo(jpeg), false);
  assert.equal(sockets.length, 1);
});
