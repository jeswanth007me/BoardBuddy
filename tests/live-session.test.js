const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");

function studio(authorize = true) {
  const element = () => ({ addEventListener(name, handler) { this[name] = handler; } });
  const elements = {};
  const get = id => elements[id] ||= element();
  const requests = [];
  const window = element();
  const audio = {};
  let tick;
  let conflict = true;
  const document = { ...element(), querySelector: get };
  const context = vm.createContext({
    document, window, Uint8Array, AbortSignal, queueMicrotask, setTimeout, clearTimeout, btoa, atob,
    currentRelayState: "live", shownSeq: 1,
    setInterval(fn) { tick = fn; }, clearInterval() { tick = null; },
    LiveAudio: class {
      async start(send, fail, grant) {
        await grant();
        audio.on = true;
        audio.send = send;
      }
      stop() { audio.on = false; }
    },
    async fetch(path, options) {
      const data = JSON.parse(options.body);
      requests.push({ path, data });
      if (data.action === "stop" && conflict) {
        conflict = false;
        return { ok: false, status: 409 };
      }
      return Response.json({ id: "example", transport: authorize ? "mock" : "cloud",
        camera: data.camera, microphone: true });
    },
  });
  for (const name of ["live-engine", "live-session"]) {
    vm.runInContext(readFileSync(require.resolve("../static/" + name + ".js"), "utf8"), context);
  }
  return { get, audio, requests, window, tick: () => tick?.(),
    async start() {
      get("#live-mic").checked = get("#live-camera").checked = true;
      get("#live-mic").change();
      await get("#live-start").click();
    } };
}

test("explicit local test sends only metadata, revokes camera independently and stops on logout", async () => {
  const { get, audio, requests, start, tick } = studio();
  await get("#live-start").click();
  assert.equal(requests.length, 0);
  await start();
  assert.equal(audio.on, true);
  audio.send(new Uint8Array([1, 2]));
  tick();
  assert.match(get("#live-count").textContent, /1 audio chunks · 1 phone frames/);
  get("#live-camera").checked = false;
  get("#live-camera").change();
  assert.equal(audio.on, true);
  assert.match(get("#live-status").textContent, /Camera off/);
  get(".logout-form").submit();
  assert.equal(audio.on, false);
  audio.send(new Uint8Array([1, 2]));
  tick();
  assert.equal(get("#live-count").textContent, "");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests.map(r => r.data.action), ["start", "remove_camera", "stop", "stop"]);
  assert.ok(requests.every(r => r.path === "/api/live/session"));
  assert.deepEqual(requests[0].data, { action: "start", microphone: true, camera: true });
  assert.ok(requests.slice(1).every(r => r.data.id === "example" && Object.keys(r.data).length === 2));
});

test("unexpected provider is refused before microphone capture", async () => {
  const { start, audio, get } = studio(false);
  await start();
  assert.equal(audio.on, false);
  assert.equal(get("#live-mic").checked, false);
});

test("microphone revocation and offline events end capture without automatic reconnect", async () => {
  const { start, audio, get, window, requests } = studio();
  await start();
  get("#live-mic").checked = false;
  get("#live-mic").change();
  assert.equal(audio.on, false);
  await start();
  window.offline();
  assert.equal(audio.on, false);
  assert.equal(requests.filter(r => r.data.action === "start").length, 2);
});
