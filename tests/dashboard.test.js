const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const source = readFileSync(require.resolve("../static/app.js"), "utf8");

class Element {
  children = [];
  listeners = {};
  style = {};
  dataset = {};
  get childElementCount() { return this.children.length; }
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  replaceChildren() { this.children = []; }
  addEventListener(event, fn) { this.listeners[event] = fn; }
  setAttribute() {}
  focus() {}
}

const settle = () => new Promise(resolve => setImmediate(resolve));

async function dashboard(items = [], intention) {
  const elements = {};
  const get = id => elements[id] ||= new Element();
  get("#csrf").content = "fixture";
  const headers = 'meta[name="csrf-token"]';
  const window = new Element();
  const posts = [];
  const part = (id, ...aliases) => ({ id, name: id, aliases: [id, ...aliases], quantity: 1 });
  const projects = [
    { id: "light", title: "Indicator", required_parts: [part("led", "diode"), part("board")] },
    { id: "sensor", title: "Light sensor", required_parts: [part("ldr"), part("board")] },
  ];
  let active = null;
  const context = vm.createContext({
    document: {
      querySelector: key => get(key === headers ? "#csrf" : key),
      createElement: () => new Element(),
      createTextNode: text => text,
    },
    window, setInterval() {},
    async fetch(path, options) {
      if (path === "/api/health") return Response.json({ provider: "gemini" });
      if (path === "/api/inventory") return Response.json({ items });
      if (path !== "/api/plan") throw new Error("Unexpected request");
      if (options.method === "POST") {
        posts.push(options);
        active = JSON.parse(options.body).project_id;
      }
      return Response.json({
        active_project_id: active, intention,
        projects: projects.map(p => p.id === active ? { ...p, steps: ["Review parts"] } : p),
      });
    },
  });
  vm.runInContext(source, context);
  await settle();
  return { get, posts, window, changePlan(id) { active = id; } };
}

test("empty, unrelated and unconfirmed equipment never suggests a project", async () => {
  for (const items of [[], [{name:"led", confirmed:false}], ...["board","OLED","diode"].map(name => [{ name, confirmed: true }])]) {
    const { get } = await dashboard(items);
    assert.equal(get("#projects-grid").childElementCount, 0);
    assert.equal(get("#active-project-section").hidden, true);
    assert.equal(get("#catalog").open, false);
    assert.equal(get("#catalog-list").childElementCount, 2);
  }
});

test("reviewing or cancelling a catalog choice does not start an experiment", async () => {
  const { get, posts } = await dashboard();
  get("#catalog-list").children[1].children[0].listeners.click();
  assert.equal(get("#plan-review").hidden, false);
  assert.equal(get("#review-title").textContent, "Light sensor");
  assert.equal(get("#active-project-section").hidden, true);
  get("#cancel-plan").listeners.click();
  assert.equal(get("#plan-review").hidden, true);
  assert.equal(posts.length, 0);
});

test("only the matching suggestion appears, and acceptance is separate from selection", async () => {
  const { get, posts, window, changePlan } = await dashboard([{ name: "Red LED", confirmed: true }]);
  const grid = get("#projects-grid");
  assert.equal(grid.childElementCount, 1);
  grid.children[0].listeners.click();
  assert.equal(get("#active-project-section").hidden, true);
  assert.equal(posts.length, 0);
  get("#accept-plan").listeners.click();
  await settle();
  assert.equal(posts[0].headers["X-CSRF-Token"], "fixture");
  assert.deepEqual(JSON.parse(posts[0].body), {project_id:"light", accepted:true});
  assert.equal(get("#active-project-section").hidden, false);
  assert.equal(get("#project-steps").childElementCount, 1);
  const netlist = get("#reference-netlist");
  assert.equal(netlist.open, false);
  netlist.open = true;
  await window.listeners.focus();
  assert.equal(netlist.open, true);
  changePlan(null);
  await window.listeners.focus();
  assert.equal(netlist.open, false);
  assert.equal(get("#active-project-section").hidden, true);
  assert.equal(get("#project-steps").childElementCount, 0);
  assert.equal(grid.childElementCount, 1);
});

test("idea matches remain suggestions and leaving an accepted plan needs confirmation", async () => {
  const { get, posts, window } = await dashboard([], {mode: "idea", label: "LED", matches: ["light"]});
  const cards = get("#projects-grid").children;
  assert.equal(cards.length, 1);
  cards[0].listeners.click();
  assert.equal(posts.length, 0);
  get("#accept-plan").listeners.click();
  await settle();
  window.confirm = () => false;
  get("#leave-plan").listeners.click();
  assert.equal(posts.length, 1);
  window.confirm = () => true;
  get("#leave-plan").listeners.click();
  await settle();
  assert.deepEqual(JSON.parse(posts[1].body), { project_id: null, leaving: "light" });
});
