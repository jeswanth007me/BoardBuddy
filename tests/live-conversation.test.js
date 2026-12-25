const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const code = ["live-transport", "live-engine", "teacher-chat", "live-conversation", "live-evaluation"]
  .map(name => fs.readFileSync(require.resolve("../static/" + name + ".js"), "utf8")).join("\n");

async function lab() {
  const controls = {}, requests = [], copies = [], playback = [], sockets = [];
  const element = () => ({
    children: [], dataset: {}, textContent: "", scrollHeight: 10, scrollTop: 0, clientHeight: 10,
    addEventListener(name, fn) { this[name] = fn; },
    append(...nodes) { this.children.push(...nodes); },
    insertBefore(node, other) { this.children.splice(this.children.indexOf(other), 0, node); },
    replaceChildren() { this.children = []; },
  });
  const get = key => controls[key] ||= element();
  const model = "gemini-4-live";
  const document = { ...element(), currentScript: {}, querySelector: get, createElement: element };
  const window = element();
  const clipboard = { async writeText(text) { copies.push(text); } };
  get("#eval-model").value = "primary";
  get("#eval-model").selectedOptions = [{ dataset: { model } }];
  class WebSocket {
    bufferedAmount = 0;
    constructor() { sockets.push(this); queueMicrotask(() => this.onopen()); }
    send(raw) {
      this.setup = JSON.parse(raw).setup;
      this.onmessage({ data: '{"setupComplete":{}}' });
    }
    close() { this.closed = true; }
  }
  vm.runInNewContext(code, {
    document, window, navigator: { clipboard }, WebSocket, performance, queueMicrotask,
    AbortSignal, Uint8Array, atob, btoa, crypto: { randomUUID: () => "mock" },
    setTimeout() {}, setInterval() {}, clearTimeout() {}, clearInterval() {},
    LiveAudio: class {
      context = { currentTime: 0 };
      nextTime = 0;
      async start(send, fail, authorize) { await authorize(); }
      play(bytes) { playback.push(bytes.length); return true; }
      interrupt() { playback.push("cut"); }
      stop() {}
    },
    async fetch(path, options) {
      assert.equal(path, "/api/live/evaluation");
      requests.push(JSON.stringify(options));
      return Response.json({ id: "mock", transport: "gemini", model,
        token: "auth_tokens/fixture", seconds: 120,
        setup: { model: "models/" + model, generationConfig: { responseModalities: ["AUDIO"] },
          inputAudioTranscription: {}, outputAudioTranscription: {} } });
    },
  });
  get("#eval-eligible").checked = get("#eval-mic").checked = true;
  await get("#eval-start").click();
  assert.equal(sockets.length, 1);
  const socket = sockets[0];
  assert.deepEqual(socket.setup.generationConfig.responseModalities, ["AUDIO"]);
  const receive = socket.onmessage;
  return { get, window, clipboard, copies, playback, requests, socket,
    send(content) { receive({ data: JSON.stringify({ serverContent: content }) }); },
    messages() {
      return get("#chat-feed").children.map(msg => {
        const [header, body] = msg.children[0].children;
        return [header.children[0].textContent, body.textContent, header.children[2].textContent];
      });
    } };
}

const voice = { parts: [{ text: "do not duplicate" },
  { inlineData: { mimeType: "audio/pcm;rate=24000", data: "AQI=" } }] };

test("native partials update the same two bubbles and copy only on click", async () => {
  const s = await lab();
  const consent = s.get("#session-consent-status");
  assert.equal(consent.hidden, false);
  assert.equal(consent.dataset.state, "active");
  assert.ok(s.get("#copy-conversation").disabled);
  s.send({ interimInputTranscription: { text: "Which" } });
  s.send({ interimInputTranscription: { text: "What is" } });
  assert.deepEqual(s.messages(), [["You", "What is", "Partial"]]);
  s.send({ inputTranscription: { text: "What" } });
  s.send({ inputTranscription: { text: " is this?" } });
  s.send({ inputTranscription: { text: "What is this?", finished: true } });
  s.send({ modelTurn: voice, outputTranscription: { text: "A" } });
  s.send({ outputTranscription: { text: " mug" } });
  assert.deepEqual(s.messages()[1], ["BoardBuddy", "A mug", "Partial"]);
  s.send({ outputTranscription: { text: "A mug." }, turnComplete: true });
  s.send({ turnComplete: true });
  assert.deepEqual(s.playback, [2]);
  assert.deepEqual(s.messages(), [["You", "What is this?", ""], ["BoardBuddy", "A mug.", ""]]);
  assert.equal(s.copies.length, 0);
  s.get("#eval-stop").click();
  assert.ok(s.socket.closed);
  assert.equal(consent.dataset.state, "ended");
  assert.equal(s.get("#session-consent-status > summary").textContent, "Session ended · Consent required again");
  s.send({ inputTranscription: { text: "detached" } });
  await s.get("#copy-conversation").click();
  assert.deepEqual(s.copies, ["You: What is this?\n\nBoardBuddy: A mug."]);
  assert.equal(s.requests.length, 2);
  assert.doesNotMatch(s.requests.join(""), /What is this|mug|detached/);
  s.window.pagehide();
  assert.deepEqual(s.messages(), []);
  assert.ok(s.get("#copy-conversation").disabled);
});

test("barge-in retains only observed text and keeps new speech through the old boundary", async () => {
  const s = await lab();
  s.send({ outputTranscription: { text: "It looks" } });
  s.send({ inputTranscription: { text: "Describe it" } });
  s.send({ interrupted: true, inputTranscription: { text: "Wait" }, outputTranscription: { text: " stale" } });
  s.send({ interrupted: true, modelTurn: voice });
  s.send({ outputTranscription: { text: " stale" }, turnComplete: true });
  s.send({ inputTranscription: { text: ", what moved?" } });
  s.send({ modelTurn: voice, outputTranscription: { text: "The mug." }, turnComplete: true });
  assert.deepEqual(s.playback, ["cut", 2]);
  assert.deepEqual(s.messages(), [["You", "Describe it", ""], ["BoardBuddy", "It looks", "Interrupted"],
    ["You", "Wait, what moved?", ""], ["BoardBuddy", "The mug.", ""]]);
  await s.get("#copy-conversation").click();
  assert.match(s.copies[0], /BoardBuddy \[Interrupted\]: It looks/);
  assert.doesNotMatch(s.copies[0], /stale|duplicate/);
});

test("missing captions leave voice intact, markup stays literal and denied clipboard stays local", async () => {
  const s = await lab();
  s.send({ modelTurn: voice, inputTranscription: { text: 12 }, turnComplete: true });
  assert.deepEqual(s.messages(), []);
  assert.deepEqual(s.playback, [2]);
  s.send({ inputTranscription: { text: "<b>test</b>" } });
  s.clipboard.writeText = async () => { throw Error("denied"); };
  await s.get("#copy-conversation").click();
  assert.match(s.get("#conversation-status").textContent, /Select and copy/);
  assert.deepEqual(s.messages(), [["You", "<b>test</b>", "Partial"]]);
  s.get(".logout-form").submit();
  assert.deepEqual(s.messages(), []);
  assert.doesNotMatch(s.requests.join(""), /<b>|denied/);
});

test("timestamped revisions replace one segment and early barge-in starts a new question", async () => {
  const s = await lab();
  s.send({ inputTranscription: { text: "Name it", finished: true } });
  s.send({ outputTranscription: { text: "A", startOffset: "0s" } });
  s.send({ outputTranscription: { text: " cap", startOffset: "0.1s" } });
  s.send({ outputTranscription: { text: " cup", startOffset: "0.1s" } });
  s.send({ inputTranscription: { text: "Now" } });
  s.send({ interrupted: true, turnComplete: true });
  s.send({ inputTranscription: { text: " what?" } });
  s.send({ outputTranscription: { text: "A spoon." }, turnComplete: true });
  assert.deepEqual(s.messages(), [["You", "Name it", ""], ["BoardBuddy", "A cup", "Interrupted"],
    ["You", "Now what?", ""], ["BoardBuddy", "A spoon.", ""]]);
});
