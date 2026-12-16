const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");

const source = readFileSync(require.resolve("../static/welcome.js"), "utf8");

function welcome(mode, ok) {
  const events = [];
  const element = () => ({
    addEventListener(type, fn) { this[type] = fn; },
    focus() {},
  });
  const button = { ...element(), dataset: { mode } };
  const form = {
    ...element(), dataset: { editor: mode },
    querySelector: element, querySelectorAll: () => [],
  };
  const choices = { querySelectorAll: () => [button], querySelector: () => button };
  const editor = { querySelectorAll: () => [form], querySelector: element };
  const root = {
    querySelector: id => ({ "#welcome-choices": choices, "#welcome-editor": editor })[id] || {},
    querySelectorAll: () => [button],
  };
  vm.runInNewContext(source, {
    document: { querySelector: id => id === ".welcome" ? root : { content: "fixture" } },
    window: { location: { replace(path) { events.push(path); } } },
    location: { hash: mode === "discover" ? "" : "#" + mode },
    FormData: class { constructor() { return []; } },
    async fetch(path, options) {
      events.push([path, options.method, options.headers["X-CSRF-Token"], JSON.parse(options.body).mode]);
      return { ok };
    },
  });
  if (mode === "discover") button.click();
  else {
    assert.equal(choices.hidden, true);
    form.submit({ preventDefault() {} });
  }
  return events;
}

test("all three modes enter Studio only after the intention saves", async () => {
  for (const mode of ["discover", "idea", "cookbook"]) {
    for (const ok of [true, false]) {
      const events = welcome(mode, ok);
      await new Promise(resolve => setImmediate(resolve));
      const expected = [["/api/intention", "POST", "fixture", mode]];
      if (ok) expected.push("/monitor");
      assert.deepEqual(events, expected);
    }
  }
});
