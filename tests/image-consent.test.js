// Run with node --test tests/image-consent.test.js. No browser or network required.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const vm = require("node:vm");
const source = readFileSync(require.resolve("../static/image-consent.js"), "utf8");

function setup(provider = "gemini", decision = "approve", limited = false) {
  const requests = [];
  const preview = { decode: async () => {}, removeAttribute() {} };
  const button = {};
  const dialog = {
    querySelector(selector) { return selector === "img" ? preview : button; },
    showModal() {
      assert.equal(button.disabled, false);
      assert.equal(requests.length, 0);
      assert.equal(this.returnValue, "");
    },
    addEventListener(event, close) {
      assert.equal(event, "close");
      this.returnValue = decision;
      close();
    },
  };
  const context = {
    document: {
      body: { dataset: { imageProvider: provider } },
      querySelector(selector) {
        return selector === "#image-consent" ? dialog : { content: "test-csrf" };
      },
    },
    window: { crypto }, Blob, FormData,
    URL: {
      createObjectURL(blob) { preview.blob = blob; return "blob:fixture"; },
      revokeObjectURL(url) { assert.equal(url, "blob:fixture"); preview.revoked = true; },
    },
    async fetch(path, options) {
      requests.push({ path, ...options });
      if (limited) return { ok: false, json: async () => ({ error: "too many" }) };
      return { ok: true, json: async () => ({ consent_token: "mock-token" }) };
    },
  };
  const workflow = vm.runInNewContext(source + "\nimageWorkflow", context);
  return { workflow, requests, preview, context };
}

test("approval binds the preview, digest and submission to one binary snapshot", async () => {
  const { workflow, requests, preview } = setup();
  const bytes = Buffer.from([0, 255, 3, 64, 128]);
  await workflow.submit(new Blob([bytes], { type: "image/jpeg" }));
  assert.deepEqual(requests.map(r => r.path), ["/api/cloud/image-consent", "/api/analyze"]);
  for (const request of requests) {
    assert.equal(request.headers["X-CSRF-Token"], "test-csrf");
    assert.equal(request.redirect, "error");
  }
  assert.deepEqual(JSON.parse(requests[0].body), {
    consent: true, provider: "gemini", mode: "manual",
    image_sha256: createHash("sha256").update(bytes).digest("hex"),
  });
  const form = requests[1].body;
  assert.equal(form.get("consent_token"), "mock-token");
  assert.equal(form.get("provider"), "gemini");
  assert.equal(form.get("mode"), "manual");
  assert.deepEqual(Buffer.from(await form.get("image").arrayBuffer()), bytes);
  assert.deepEqual(Buffer.from(await preview.blob.arrayBuffer()), bytes);
  assert.equal(preview.revoked, true);
});

test("cancellation never requests a grant or sends an image", async () => {
  const { workflow, requests, preview } = setup("gemini", "cancel");
  assert.equal(await workflow.submit(new Blob(["fixture"])), null);
  assert.equal(requests.length, 0);
  assert.equal(preview.revoked, true);
});

test("missing Web Crypto fails closed", async () => {
  const { workflow, requests, context } = setup();
  context.window.crypto = undefined;
  await assert.rejects(workflow.submit(new Blob(["fixture"])), /HTTPS/);
  assert.equal(requests.length, 0);
});

test("failed image decode prevents approval", async () => {
  const { workflow, requests, preview } = setup();
  preview.decode = async () => { throw new Error("bad image"); };
  await assert.rejects(workflow.submit(new Blob(["fixture"])), /bad image/);
  assert.equal(requests.length, 0);
  assert.equal(preview.revoked, true);
});

test("consent rate limit stops upload without retry", async () => {
  const { workflow, requests } = setup("gemini", "approve", true);
  await assert.rejects(workflow.submit(new Blob(["fixture"])), /too many/);
  assert.deepEqual(requests.map(r => r.path), ["/api/cloud/image-consent"]);
});

test("Ollama submits directly without cloud metadata", async () => {
  const { workflow, requests } = setup("ollama");
  await workflow.submit(new Blob(["fixture"]));
  assert.deepEqual(requests.map(r => r.path), ["/api/analyze"]);
  assert.deepEqual([...requests[0].body.keys()], ["image"]);
});

test("camera controls and periodic tick remain disabled with an active stream", async () => {
  const controls = {};
  const context = vm.createContext({
    document: { querySelector: id => controls[id] ||= { dataset: {}, addEventListener() {} } },
    window: { addEventListener() {}, isSecureContext: true },
    navigator: { mediaDevices: { getUserMedia() {} } },
    imageWorkflow: { cloud: true },
  });
  vm.runInContext(readFileSync(require.resolve("../static/camera.js"), "utf8"), context);
  vm.runInContext("cameraStream = {}; updateControls(); togglePeriodicAnalysis()", context);
  assert.equal(controls["#periodic-toggle"].disabled, true);
  assert.equal(controls["#capture-analyze"].disabled, false);
  assert.equal(vm.runInContext("periodicActive", context), false);
  await vm.runInContext("periodicActive = true; runPeriodicTick()", context);
});

test("monitor polls live frames but only manual review submits the displayed blob", async () => {
  const frames = [new Blob(["first"]), new Blob(["second"])];
  const submitted = [];
  const controls = {};
  for (const id of ["#relay-image", "#monitor-placeholder", "#monitor-badge", "#monitor-analyze-btn"]) {
    controls[id] = { dataset: {}, classList: { toggle() {} }, addEventListener() {} };
  }
  let nextPoll;
  let seq = 1;
  const paths = [];
  const context = vm.createContext({
    document: { querySelector: id => controls[id] },
    window: { setTimeout(callback) { nextPoll = callback; } },
    URL: { createObjectURL: () => "blob:fixture", revokeObjectURL() {} },
    imageWorkflow: { cloud: true, submit(blob) { submitted.push(blob); return null; } },
    async fetch(path) {
      paths.push(path);
      return { ok: true, headers: { get: () => seq }, blob: async () => frames[seq - 1],
        json: async () => ({ seq, state: "live", age_seconds: 0 }) };
    },
  });
  vm.runInContext(readFileSync(require.resolve("../static/monitor.js"), "utf8"), context);
  await new Promise(resolve => setImmediate(resolve));
  await vm.runInContext('performAnalysis("auto")', context);
  assert.equal(submitted.length, 0);
  await vm.runInContext('performAnalysis("manual")', context);
  seq++;
  await nextPoll();
  assert.deepEqual(paths, ["/api/relay/status", "/api/relay/frame", "/api/relay/status", "/api/relay/frame"]);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0], frames[0]);
  assert.equal(vm.runInContext("shownSeq", context), 2);
});

test("Studio disables frame review when an earlier live feed goes stale", async () => {
  const button = { addEventListener() {} };
  let submitted = false;
  const context = vm.createContext({
    document: { querySelector: id => id === "#monitor-analyze-btn" ? button : null },
    console: { error() {} },
    imageWorkflow: { cloud: true, submit() { submitted = true; } },
  });
  vm.runInContext(readFileSync(require.resolve("../static/monitor.js"), "utf8"), context);
  vm.runInContext('shownSeq = 1; renderRelayStatus({ state: "live", age_seconds: 0 })', context);
  assert.equal(button.disabled, false);
  vm.runInContext('renderRelayStatus({ state: "stale", age_seconds: 8 })', context);
  assert.equal(button.disabled, true);
  await context.performAnalysis("manual");
  assert.equal(submitted, false);
});

test("project and component checks are explicitly local only", async () => {
  const cloud = setup(), local = setup("ollama");
  const frame = new Blob(["fixture"], { type: "image/jpeg" });
  for (const check of [{ project: "led-blinker" }, { identify: true }]) {
    await assert.rejects(cloud.workflow.submit(frame, check), /local provider/);
    await local.workflow.submit(frame, check);
  }
  assert.equal(cloud.requests.length, 0);
  assert.equal(local.requests[0].body.get("kit_project"), "led-blinker");
  assert.equal(local.requests[1].body.get("identify_part"), "1");
  assert.equal(local.requests[1].body.has("kit_project"), false);
});

test("teacher transmission requires separate opt-in on both requests", async () => {
  const { workflow, requests } = setup();
  await workflow.submit(new Blob(["fixture"], { type: "image/webp" }), null, true);
  assert.equal(JSON.parse(requests[0].body).send_teacher_image, true);
  assert.equal(requests[1].body.get("send_teacher_image"), "1");
});
