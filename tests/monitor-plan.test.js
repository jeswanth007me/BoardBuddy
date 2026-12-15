const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const source = readFileSync(require.resolve("../static/monitor.js"), "utf8");

function monitor() {
  const messages = [];
  const controls = {
    "#accepted-plan": {}, "#experiment-prompts": {}, "#monitor-netlist": {},
    "#step-instruction-text": {}, "#experiment-title": {},
    "#chat-feed": {
      append(node) { messages.push(node); },
      querySelectorAll() { return messages.slice(); },
    },
  };
  const project = { id: "light", title: "Light", required_parts: [], steps: ["Inspect", "Review"] };
  let active = null;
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
      if (url === "/api/plan") return Response.json({ projects: [project], active_project_id: active });
      if (url === "/api/inventory") return Response.json({ items: [] });
      if (url === "/api/chat") return new Promise(resolve => { finishChat = resolve; });
      throw Error(url);
    },
  });
  vm.runInContext(source, context);
  return {
    controls, messages, context,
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
