const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const source = ["teacher-chat", "monitor"].map(name =>
  readFileSync(require.resolve("../static/" + name + ".js"), "utf8")).join("\n");

function monitor() {
  const messages = [];
  const controls = {
    "#review-step-btn": {
      addEventListener(event, fn) { this[event] = fn; },
      setAttribute(key, value) { this[key] = value; },
    },
    "#kit-result": {}, "#part-result": {},
    "#kit-check": { addEventListener(event, fn) { this[event] = fn; } },
    "#identify-part": { addEventListener(event, fn) { this[event] = fn; } },
    "#studio-tools": { querySelectorAll: () => [controls["#studio-progress"]] },
    "#studio-progress": {}, "#goal-label": {}, "#goal-action": {},
    "#next-step-btn": { addEventListener(event, fn) { this[event] = fn; } },
    "#accepted-plan": {}, "#experiment-prompts": {}, "#monitor-netlist": {},
    "#step-instruction-text": {}, "#experiment-title": {},
    "#chat-feed": {
      append(node) { messages.push(node); },
      querySelectorAll() { return messages.slice(); },
    },
  };
  const project = { id: "light", title: "Light", required_parts: [], steps: ["Inspect", "Review"] };
  let active = null;
  let intention;
  let finishChat;
  const context = vm.createContext({
    document: {
      querySelector: id => controls[id],
      querySelectorAll: () => [],
      createElement: () => ({
        append() {},
        remove() {
          const i = messages.indexOf(this);
          if (i >= 0) messages.splice(i, 1);
        },
      }),
    },
    window: { addEventListener() {}, setTimeout() {}, clearTimeout() {} },
    console: { error() {} }, setInterval() {}, AbortController, imageWorkflow: { cloud: true },
    async fetch(url) {
      if (url === "/api/plan") return Response.json({ projects: [project], active_project_id: active, intention });
      if (url === "/api/inventory") return Response.json({ items: [] });
      if (url === "/api/chat") return new Promise(resolve => { finishChat = resolve; });
      throw Error(url);
    },
  });
  vm.runInContext(source, context);
  return {
    controls, messages, context,
    async goal(mode, label) { intention = { mode, label }; await context.loadProjects(); },
    async change(id) { active = id; await context.loadProjects(); },
    reply() { finishChat(Response.json({ reply: "Old plan advice" })); },
  };
}

test("monitor never falls back to the first template and closes the netlist on exit", async () => {
  const { controls, change, context } = monitor();
  await change(null);
  assert.equal(controls["#accepted-plan"].hidden, true);
  assert.equal(controls["#experiment-prompts"].hidden, true);
  assert.equal(vm.runInContext("currentStepIndex", context), null);
  await change("light");
  assert.equal(controls["#accepted-plan"].hidden, false);
  assert.equal(controls["#step-instruction-text"].textContent, "Inspect");
  controls["#monitor-netlist"].open = true;
  await change(null);
  assert.equal(controls["#accepted-plan"].hidden, true);
  assert.equal(controls["#monitor-netlist"].open, false);
});

test("a delayed teacher answer cannot enter a different plan", async () => {
  const { context, change, reply, messages } = monitor();
  await change("light");
  const pending = context.sendChatMessage("Explain this step");
  assert.equal(messages.length, 2);
  await change(null);
  reply();
  await pending;
  assert.equal(messages.length, 0);
});

test("inventory name matches do not confuse different components", () => {
  const { context } = monitor();
  assert.equal(context.partMatch(["led"], "OLED display"), false);
  assert.equal(context.partMatch(["resistor"], "photoresistor"), false);
  assert.equal(context.partMatch(["led"], "Red LED"), true);
});

test("Studio links each goal to the appropriate task without starting a plan", async () => {
  const { controls, goal } = monitor();
  for (const [mode, href] of [["idea", "/dashboard#project-recommendations"],
    ["discover", "/dashboard#components"], ["cookbook", "/welcome#cookbook"]]) {
    await goal(mode, "<img src=x>");
    assert.equal(controls["#goal-label"].textContent, "<img src=x>");
    assert.equal(controls["#goal-action"].href, href);
    assert.equal(controls["#studio-tools"].hidden, true);
    assert.equal(controls["#step-instruction-text"].textContent, "");
  }
});

test("accepted steps advance manually and disclosures reset on exit", async () => {
  const { controls, change } = monitor();
  await change("light");
  assert.equal(controls["#studio-tools"].hidden, false);
  controls["#studio-progress"].open = true;
  controls["#next-step-btn"].click();
  assert.equal(controls["#step-instruction-text"].textContent, "Review");
  await change(null);
  assert.equal(controls["#studio-progress"].open, false);
  assert.equal(controls["#studio-tools"].hidden, true);
  assert.equal(controls["#step-instruction-text"].textContent, "");
});

test("shared diagrams only render reviewed templates and never claim wiring verification", () => {
  const context = vm.createContext({});
  vm.runInContext(readFileSync(require.resolve("../static/circuit.js"), "utf8"), context);
  for (const id of ["led-blinker", "esp32-temp", "ldr-sensor"]) {
    assert.match(context.generateCircuitSvg(id, { confirmedCount: 0, total: 2 }), /DO NOT POWER/);
    assert.match(context.generateCircuitSvg(id, { confirmedCount: 2, total: 2 }), /KEEP POWER OFF/);
  }
  assert.equal(context.generateCircuitSvg("<script>", {}), "");
});

test("student requeues a step explicitly, can undo, and leaving clears review", async () => {
  const { controls, change, context } = monitor();
  const review = controls["#review-step-btn"], next = controls["#next-step-btn"];
  await change("light");
  review.click();
  assert.equal(review["aria-pressed"], "true");
  assert.equal(vm.runInContext("currentStepIndex", context), 1);
  review.click();
  assert.equal(review["aria-pressed"], "false");
  review.click();
  next.click();
  assert.equal(next.textContent, "Review step 1");
  next.click();
  assert.equal(controls["#step-instruction-text"].textContent, "Inspect");
  assert.ok(next.disabled);
  await change(null);
  await change("light");
  next.click();
  assert.ok(next.disabled);
});

test("kit check selects one frame and stale results cannot follow a changed project", async () => {
  const { controls, change, context } = monitor();
  await change("light");
  const check = controls["#kit-check"], result = controls["#kit-result"];
  let release;
  context.imageWorkflow.cloud = false;
  context.imageWorkflow.submit = async (frame, check) => {
    assert.equal(frame, "first");
    assert.equal(check.project, "light");
    return new Promise(resolve => { release = resolve; });
  };
  await check.click();
  assert.match(result.textContent, /Turn the camera on/);
  vm.runInContext('currentRelayState = "live"; displayedFrame = "first"', context);
  const pending = check.click();
  assert.ok(check.disabled);
  await change(null);
  release(Response.json({ project_id: "light", kit: { parts: [{ name: "LED", status: "missing" }] } }));
  await pending;
  assert.equal(result.textContent, "");
  assert.equal(check.disabled, false);
});

test("photo check reports uncertainty while keeping the inventory unchanged", async () => {
  const { controls, change, context } = monitor();
  await change("light");
  context.imageWorkflow.cloud = false;
  vm.runInContext('currentRelayState = "live"; displayedFrame = "frame"', context);
  context.imageWorkflow.submit = async () => Response.json({
    project_id: "light", kit: { parts: [{ name: "LED", status: "unsure" }], ready: true },
  });
  await controls["#kit-check"].click();
  assert.match(controls["#kit-result"].textContent, /Check more closely · LED/);
  assert.equal(vm.runInContext("inventory.length", context), 0);
  context.imageWorkflow.submit = async () => Response.json({
    part: { name: "LDR", purpose: "Light sensor", tip: "Check markings" },
  });
  await controls["#identify-part"].click();
  assert.match(controls["#part-result"].textContent, /Possible match · LDR/);
});
