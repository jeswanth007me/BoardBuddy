const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const source = readFileSync(require.resolve("../static/live-evaluation.js"), "utf8");

function studio(options = {}) {
  const el = () => ({ dataset: {}, focus() { this.focused = true; },
    getAttribute(k) { return this[k]; }, dispatchEvent(event) { this[event.type]?.(event); }, setAttribute(k, v) { this[k] = v; }, addEventListener(key, fn) { this[key] = fn; } });
  const controls = {};
  const get = id => controls[id] ||= el();
  const model = get("#eval-model");
  if (options.preflight) get("#eval-start").dataset.preflight = "true";
  model.value = options.choice || "primary";
  model.selectedOptions = [{ dataset: { model: "primary-model" } }];
  const mic = get("#eval-mic"), eligible = get("#eval-eligible");
  const calls = [], audio = {}, engine = {}, window = el();
  if (options.page) {
    window.location = new URL(options.page);
    controls["#lab-monitor"] = new URL("https://sample-5081.app.github.dev/monitor");
    get("#lab-route").hidden = true;
  }
  const part = get("part");
  part.value = "led";
  const panel = { dataset: { lesson: "led-blinker" } };
  if (options.video || options.audioLab) {
    const setup = get("#session-setup");
    setup.open = false;
    setup.showModal = () => { setup.open = true; };
    setup.close = () => { setup.open = false; };
    get("#session-consent-status").hidden = true;
  }
  if (options.video) {
    get("#lesson-choice").open = false;
    Object.assign(get("#eval-start").dataset, {
      multimodal: "true", household: String(!!options.household),
    });
    model.selectedOptions[0].dataset.model = "gemini-4-live";
    const source = { readyState: 2, dataset: { frameId: "1" },
      srcObject: { getVideoTracks: () => [{ readyState: "live" }] } };
    window.boardBuddyPhoneSource = () => source;
    window.dispatchEvent = event => { window.ended = event.type; };
    if (!options.household) {
      get("#eval-project").value = "";
      get("#eval-mode").value = "discover";
      get("#eval-goal").value = "";
      part.dataset = { project: panel.dataset.lesson };
    }
  }
  if (options.studio) {
    part.dataset = { project: panel.dataset.lesson };
    get("#eval-project").value = panel.dataset.lesson;
    get("#eval-goal").value = "LED indicator";
    get("#eval-mode").value = "cookbook";
  }
  if (options.compact) {
    eligible.dataset.disclosure = "combined";
    mic.dataset.media = "Microphone";
    get("#eval-camera").dataset.media = "Phone images";
    get("#eval-project").value = "";
    model.dataset.model = model.selectedOptions[0].dataset.model;
    delete model.selectedOptions;
  }
  const document = { ...el(), querySelector: get, querySelectorAll: sel => sel === "[data-lesson]" ? [panel] : [part] };
  let expiry, tick;
  const controlsScript = options.studio || options.audioLab ? readFileSync(require.resolve("../static/studio-controls.js"), "utf8") : "";
  vm.runInNewContext(controlsScript + "\n" + source, {
    LiveConversation: class {
      clear() {}
      finish() {}
      receive(event) { engine.caption = event; }
    },
    Event, performance: { now: () => options.now },
    crypto: { randomUUID: () => "attempt" }, window, document, AbortSignal,
    setTimeout(fn, ms) { assert.equal(ms, 120000); expiry = fn; },
    setInterval(fn) { tick = fn; }, clearInterval() {}, clearTimeout() {},
    LiveAudio: class {
      sources = new Set();
      context = { currentTime: 1, outputLatency: 0.025 };
      nextTime = 0;
      constructor(settings) { audio.settings = settings; audio.player = this; }
      async resumeOutput() { this.blocked = false; return true; }
      play() {
        this.lastReject = options.reject;
        if (this.lastReject) return false;
        this.nextTime = Math.max(this.context.currentTime, this.nextTime) + 0.1;
        this.sources.add(this.nextTime);
        return true;
      }
      async start(send, fail, authorize) { await authorize(); audio.send = send; }
      stop() { audio.stopped = true; return this.interrupt(); }
      interrupt() {
        audio.interrupted = true;
        const count = this.sources.size;
        this.sources.clear();
        this.nextTime = 0;
        return count;
      }
    },
    LiveEngine: class {
      constructor(callbacks) { Object.assign(engine, callbacks); }
      async start(name, settings) { engine.name = name; engine.settings = settings; }
      allowFrames() { return true; }
      offerFrame(source) { engine.frame = source.dataset.frameId; }
      sendAudio(bytes) { engine.sent = bytes; return !options.congested; }
      stop() { engine.stopped = true; }
    },
    async fetch(path, params) {
      assert.equal(path, "/api/live/evaluation");
      const data = JSON.parse(params.body);
      calls.push(data);
      audio.page = params.headers["X-BoardBuddy-Page"];
      if (options.preflight) return Response.json(options.reply, { status: options.status });
      if (params.headers["X-Lab-Metrics"]) audio.metrics = JSON.parse(params.headers["X-Lab-Metrics"]);
      if (data.action === "start") {
        await options.wait;
        const name = options.video ? "gemini-4-live" : options.model || "primary-model";
        return Response.json({ id: "attempt", video: options.video, transport: "gemini", model: name,
          setup: { model: "models/" + name }, token: "auth_tokens/fixture", seconds: 120 });
      }
      return Response.json({ active: false });
    },
  });
  return { get, mic, eligible, calls, model, audio, engine, window, tick: () => tick(), expiry: () => expiry(),
    start() {
      mic.checked = eligible.checked = true;
      mic.change();
      return get("#eval-start").click();
    } };
}

test("evaluation requires both consents, blocks camera, and revocation cuts pending chunks", async () => {
  const s = studio();
  s.mic.checked = true;
  await s.get("#eval-start").click();
  assert.deepEqual(s.calls, []);
  await s.start();
  assert.deepEqual(s.calls[0], { action: "start", choice: "primary", attempt: "attempt",
    microphone: true, eligible: true, camera: false });
  s.engine.onMetric("setup", 35);
  assert.match(s.get("#eval-metrics").textContent, /35 ms/);
  s.audio.send("one");
  s.engine.onStatus("reconnecting");
  assert.ok(s.audio.interrupted);
  s.audio.send("two");
  s.mic.checked = false;
  s.mic.change();
  s.audio.send("three");
  assert.equal(s.engine.sent, "one");
  assert.ok(s.engine.stopped && s.audio.stopped);
  assert.equal(s.calls.at(-1).action, "stop");
  assert.deepEqual(s.audio.metrics, { setup: 35, micStarted: true, cleanupRequested: true, end: "stop" });
});

test("manual fallback only, quota ends evaluation and no credential enters controls", async () => {
  const s = studio({ choice: "fallback", model: "fallback-model" });
  s.model.selectedOptions[0].dataset.model = "fallback-model";
  await s.start();
  assert.equal(s.engine.name, "fallback-model");
  s.engine.onDisconnect("quota");
  assert.match(s.get("#live-status").textContent, /Quota/);
  assert.deepEqual(s.calls.map(c => c.action), ["start", "stop"]);
  assert.doesNotMatch(JSON.stringify(s.calls) + s.get("#live-status").textContent, /auth_tokens/);
});

test("stale or substituted grants never connect or start the microphone", async () => {
  let resolve;
  const s = studio({ wait: new Promise(done => { resolve = done; }) });
  const pending = s.start();
  s.get("#eval-stop").click();
  resolve();
  await pending;
  const other = studio({ model: "unselected" });
  await other.start();
  for (const x of [s, other]) {
    assert.equal(x.engine.name, undefined);
    assert.equal(x.audio.send, undefined);
    assert.equal(x.calls.at(-1).action, "stop");
  }
});

test("expiry, authorization loss and page exit close both devices", async () => {
  for (const end of [s => s.expiry(), s => s.tick(), s => s.window.pagehide()]) {
    const s = studio();
    await s.start();
    await end(s);
    assert.ok(s.audio.stopped && s.engine.stopped);
    assert.ok(!s.mic.checked && !s.eligible.checked);
  }
});

test("offline preflight uses the Start contract and never starts media or a transport", async () => {
  for (const [status, reply, message] of [
    [200, { preflight: true, model: "primary-model" }, /Offline check passed/],
    [403, { error: "origin" }, /origin · HTTP 403/],
    [401, { error: "private text" }, /http · HTTP 401/],
  ]) {
    const s = studio({ preflight: true, status, reply });
    await s.start();
    assert.equal(s.calls.length, 1);
    assert.equal(s.calls[0].action, "start");
    assert.equal(s.calls[0].camera, false);
    assert.equal(s.audio.send, undefined);
    assert.equal(s.engine.name, undefined);
    assert.match(s.get("#live-status").textContent, message);
    assert.doesNotMatch(s.get("#live-status").textContent, /private text/);
    assert.ok(!s.mic.checked && !s.eligible.checked);
  }
});

test("Discover can start the real Studio session without selecting a project or plan", async () => {
  const s = studio({ video: true, now: 0 });
  s.get("#session-setup-open").click();
  assert.equal(s.get("#lesson-choice").open, false);
  assert.equal(s.get("#session-setup").open, true);
  for (const id of ["#eval-mic", "#eval-eligible", "#eval-camera", "#eval-disclosure"]) {
    s.get(id).checked = true;
  }
  await s.get("#eval-start").click();
  assert.deepEqual(s.calls[0].studio, { project: null, step: null, mode: "discover", goal: "" });
  assert.equal(s.calls[0].accepted, false);
  assert.deepEqual(s.calls[0].parts, []);
  assert.equal(s.engine.name, "gemini-4-live");
  assert.equal(s.engine.settings.video, true);
  s.get("#eval-stop").click();
});

test("Discover preflight needs consent choices but not a project or accepted plan", async () => {
  const s = studio({ video: true, preflight: true, status: 200,
    reply: { preflight: true, model: "gemini-4-live" } });
  s.get("#session-setup-open").click();
  assert.equal(s.get("#lesson-choice").open, false);
  assert.equal(s.get("#session-setup").open, true);
  s.get("#eval-mic").checked = true;
  s.get("#eval-eligible").checked = true;
  s.get("#eval-camera").checked = true;
  s.get("#eval-disclosure").checked = true;
  await s.get("#eval-start").click();
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.calls[0].studio, { project: null, step: null, mode: "discover", goal: "" });
  assert.equal(s.calls[0].accepted, false);
  assert.deepEqual(s.calls[0].parts, []);
  assert.match(s.get("#live-status").textContent, /Offline check passed · No token or media/);
  assert.equal(s.engine.name, undefined);
  assert.equal(s.audio.send, undefined);
});

test("Other learning modes still require a guided project before opening session consent", async () => {
  const s = studio({ video: true, preflight: true, status: 200,
    reply: { preflight: true, model: "gemini-4-live" } });
  s.get("#eval-mode").value = "idea";
  s.get("#session-setup-open").click();
  assert.equal(s.get("#lesson-choice").open, true);
  assert.equal(s.get("#session-setup").open, false);
  await s.get("#eval-start").click();
  assert.equal(s.calls.length, 0);
});

test("offline route guidance sends a fixed label without the browser address", async () => {
  const s = studio({ preflight: true, page: "http://127.0.0.1:5081/monitor?private",
    status: 403, reply: { error: "origin" } });
  assert.equal(s.get("#lab-route").hidden, false);
  await s.start();
  assert.equal(s.audio.page, "different");
  assert.match(s.get("#live-status").textContent, /Open the private lab/);
  assert.equal(s.calls.length, 1);
});

test("estimated reply and barge-in measurements use activity timestamps only", async () => {
  const clock = { now: 50 };
  const s = studio(clock);
  await s.start();
  const frame = Uint8Array.of(0, 10);
  s.audio.send(frame);
  clock.now = 400;
  s.engine.onAudio(frame);
  clock.now = 500;
  s.audio.send(frame);
  clock.now = 650;
  s.engine.onInterrupt();
  s.get("#eval-stop").click();
  assert.equal(s.audio.metrics.estimatedReply, 375);
  assert.equal(s.audio.metrics.estimatedBarge, 150);
  assert.equal(s.audio.metrics.scheduled, 1);
});

test("Stop separates rejected chunks, stale tails and intentional playback cancellations", async () => {
  const settings = { now: 0 };
  const s = studio(settings);
  const frame = Uint8Array.of(0, 10);
  await s.start();
  assert.equal(s.audio.settings.maxQueueMs, 1500);
  s.engine.onAudio(frame);
  s.engine.onAudio(frame);
  s.engine.onInterrupt();
  s.engine.onStale();
  s.engine.onAudio(frame);
  s.engine.onInterrupt("recovery");
  s.engine.onStatus("reconnecting");
  s.engine.onStatus("connected");
  s.engine.onAudio(frame);
  for (const reason of ["overflow", "sourceLimit", "stale"]) {
    settings.reject = reason;
    s.engine.onAudio(frame);
  }
  s.get("#eval-stop").click();
  assert.deepEqual(s.audio.metrics, {
    scheduled: 4, peakQueueMs: 200, interruptChunks: 2, interrupts: 1, recoveryChunks: 1,
    stale: 2, overflow: 1, sourceLimit: 1, dropped: 2, stopChunks: 1,
    micStarted: true, cleanupRequested: true, end: "stop",
  });
});

test("a scheduling failure ends the run without replay, reconnect or raw errors", async () => {
  const s = studio({ reject: "scheduleError" });
  await s.start();
  s.engine.onAudio(Uint8Array.of(0, 10));
  assert.equal(s.audio.metrics.scheduleError, 1);
  assert.equal(s.audio.metrics.dropped, 1);
  assert.equal(s.audio.metrics.end, "audio");
  assert.ok(s.audio.stopped && s.engine.stopped);
  assert.deepEqual(s.calls.map(c => c.action), ["start", "stop"]);
});

test("unsent microphone activity cannot start a barge-in timer", async () => {
  const s = studio({ now: 100, congested: true });
  await s.start();
  const frame = Uint8Array.of(0, 10);
  s.engine.onAudio(frame);
  s.audio.send(frame);
  s.engine.onInterrupt();
  s.get("#eval-stop").click();
  assert.equal(s.audio.metrics.micSkipped, 1);
  assert.equal(s.audio.metrics.estimatedBarge, undefined);
});

test("private video needs every choice and cuts both media on revoke, expiry, stop or phone loss", async () => {
  for (const reason of ["camera", "mic", "expiry", "stop", "phone"]) {
    const s = studio({ video: true, studio: true, now: 0 });
    await s.start();
    assert.equal(s.calls.length, 0);
    for (const id of ["part", "#eval-disclosure", "#eval-accepted", "#eval-camera"]) s.get(id).checked = true;
    await s.start();
    assert.equal(s.calls[0].camera, true);
    assert.deepEqual(s.calls[0].parts, ["led"]);
    assert.ok(s.engine.settings.videoAllowed());
    assert.equal(s.engine.frame, "1");
    s.audio.send("first");
    if (reason === "expiry") s.expiry();
    else if (reason === "stop") s.get("#eval-stop").click();
    else if (reason === "phone") s.window["boardbuddy-phone-ended"]();
    else {
      const input = s.get("#eval-" + reason);
      input.checked = false;
      input.change();
    }
    assert.equal(s.window.ended, "boardbuddy-media-stop");
    assert.ok(s.audio.stopped && s.engine.stopped);
    assert.equal(s.engine.settings.videoAllowed(), false);
    s.audio.send("late");
    assert.equal(s.engine.sent, "first");
    assert.deepEqual(s.calls.map(c => c.action), ["start", "stop"]);
  }
});

test("household lab sends no plan or parts and still requires camera and disclosure", async () => {
  const s = studio({ video: true, household: true, now: 0 });
  s.get("#session-setup-open").click();
  assert.equal(s.get("#session-setup").open, true);
  s.get("#eval-camera").checked = true;
  await s.start();
  assert.equal(s.calls.length, 0);
  s.get("#eval-disclosure").checked = true;
  await s.start();
  assert.equal(s.get("#session-setup").open, false);
  assert.equal(s.get("#session-consent-status").hidden, false);
  assert.equal(s.get("#session-consent-status > summary").textContent, "Session consent active");
  assert.deepEqual(s.calls[0], { action: "start", attempt: "attempt", choice: "primary",
    eligible: true, camera: true, microphone: true, disclosure: true, household: true });
  s.get("#eval-camera").checked = false;
  s.get("#eval-camera").change();
  assert.equal(s.get("#session-consent-status > summary").textContent, "Session ended · Consent required again");
  assert.ok(s.audio.stopped && s.engine.stopped);
});

test("Studio sends the accepted snapshot and follows captions, playback, mute and revocation", async () => {
  const s = studio({ video: true, studio: true, now: 0 });
  s.get("part").checked = true;
  s.get("part").change();
  for (const id of ["#eval-disclosure", "#eval-accepted", "#eval-camera"]) s.get(id).checked = true;
  await s.start();
  assert.deepEqual(s.calls[0].studio, { mode: "cookbook", goal: "LED indicator", step: 1, project: "led-blinker" });
  const status = s.get("#live-status");
  const speaker = s.get("#audio-speaker-btn");
  assert.match(status.textContent, /Listening/);
  assert.equal(status.dataset.state, "listening");
  assert.equal(s.get("#audio-mic-btn")["aria-pressed"], "true");
  const event = { input: { text: "What is this?", finished: true } };
  s.engine.onTranscript(event);
  assert.equal(s.engine.caption, event);
  assert.match(status.textContent, /Thinking/);
  assert.equal(status.dataset.state, "thinking");
  const pcm = new Uint8Array([0, 32]);
  s.engine.onAudio(pcm);
  assert.match(status.textContent, /Speaking/);
  assert.equal(status.dataset.state, "speaking");
  s.engine.onInterrupt();
  assert.match(status.textContent, /Interrupted/);
  assert.equal(status.dataset.state, "listening");
  speaker.click();
  s.engine.onAudio(pcm);
  assert.doesNotMatch(status.textContent, /Speaking/);
  assert.equal(speaker["aria-pressed"], "false");
  speaker.click();
  assert.equal(speaker["aria-pressed"], "true");
  s.engine.onAudio(pcm);
  assert.match(status.textContent, /Speaking/);
  assert.match(s.get("#eval-metrics").textContent, /3 PCM.*1 muted.*2 scheduled/);
  s.get("#eval-goal").input();
  assert.ok(s.engine.stopped && s.audio.stopped && speaker.disabled);
  assert.equal(s.get("#eval-accepted").checked, false);
  assert.match(status.textContent, /Disconnected/);
  assert.equal(status.dataset.state, "disconnected");
  s.engine.onTranscript({ output: { text: "late" } });
  assert.equal(s.engine.caption, event);
});

test("private audio-only speaker resumes suspended playback without another grant", async () => {
  const s = studio({ audioLab: true });
  s.get("#session-setup-open").click();
  assert.equal(s.get("#session-setup").open, true);
  await s.start();
  assert.equal(s.get("#session-setup").open, false);
  assert.equal(s.calls[0].camera, false);
  const speaker = s.get("#audio-speaker-btn");
  const pcm = Uint8Array.of(0, 64);
  s.audio.player.blocked = true;
  s.audio.player.onOutputChange();
  assert.equal(speaker.title, "Resume playback");
  s.engine.onAudio(pcm);
  assert.match(s.get("#eval-metrics").textContent, /1 blocked.*0 scheduled/);
  await speaker.click();
  s.engine.onAudio(pcm);
  assert.match(s.get("#eval-metrics").textContent, /1 blocked.*1 scheduled/);
  assert.equal(s.calls.length, 1);
  s.get("#eval-stop").click();
  assert.equal(speaker.disabled, true);
});

test("compact consent requires an explicit lesson, disclosure and both revocable permissions", async () => {
  for (const revoke of ["#eval-mic", "#eval-camera", "#eval-eligible"]) {
    const s = studio({ video: true, studio: true, compact: true, now: 0 });
    const open = s.get("#session-setup-open"), start = s.get("#eval-start");
    const lesson = s.get("#lesson-choice"), project = s.get("#eval-project");
    const setup = s.get("#session-setup"), camera = s.get("#eval-camera");
    open.click();
    assert.ok(lesson.open && !setup.open && project.focused);
    project.value = "led-blinker";
    project.change();
    assert.ok(s.get("#eval-accepted").disabled);
    s.get("part").checked = true;
    s.get("part").change();
    const accepted = s.get("#eval-accepted");
    assert.equal(accepted.disabled, false);
    accepted.checked = true;
    accepted.change();
    assert.equal(lesson.open, false);
    open.click();
    assert.ok(setup.open);
    s.mic.click();
    camera.click();
    await start.click();
    assert.equal(s.calls.length, 0);
    s.eligible.checked = true;
    s.eligible.change();
    camera.click();
    await start.click();
    assert.equal(s.calls.length, 0);
    camera.click();
    assert.equal(start.disabled, false);
    await start.click();
    assert.equal(s.calls.length, 1);
    for (const name of ["eligible", "disclosure", "camera", "microphone", "accepted"]) {
      assert.equal(s.calls[0][name], true);
    }
    open.click();
    if (revoke === "#eval-eligible") {
      s.eligible.checked = false;
      s.eligible.change();
    } else s.get(revoke).click();
    assert.ok(s.engine.stopped && s.audio.stopped && !setup.open);
    assert.equal(camera["aria-pressed"], "false");
    assert.equal(s.mic["aria-pressed"], "false");
    assert.ok(!s.eligible.checked && !accepted.checked && start.disabled);
  }
});
