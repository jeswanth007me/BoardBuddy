const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = require("node:fs").readFileSync(require.resolve("../static/teacher-image.js"), "utf8");

function fixture(result) {
  const elements = {}, calls = [], messages = [], released = [];
  const get = id => elements[id] ||= { dataset: { send: "yes" }, querySelector: () => get("img"),
    focus() {}, removeAttribute() {}, async decode() {} };
  vm.runInNewContext(source, {
    document: { querySelector: id => get(id.slice("#teacher-".length)) },
    window: { addEventListener() {} },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL: url => released.push(url) },
    imageWorkflow: { cloud: true, async submit(...args) { calls.push(args); return result; } },
    appendChatMessage: (...args) => messages.push(args),
  });
  const select = (type, size = 24) => {
    get("file").files = [{ type, size }];
    return get("file").onchange();
  };
  return { get, select, calls, messages, released };
}

test("selection and removal stay local, only Analyze shows returned evidence", async () => {
  const { get, select, calls, messages, released } = fixture({ ok: true, json: async () => ({
    components: [{ name: "part", evidence: "fixture marking", uncertainty: "unknown rating" }],
  }) });
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    await select(type);
    assert.equal(get("photo").hidden, false);
    get("remove").onclick();
    assert.equal(get("photo").hidden, true);
  }
  assert.equal(released.length, 3);
  await select("application/pdf");
  assert.equal(get("photo").hidden, true);
  await select("image/png", 8388609);
  assert.equal(get("photo").hidden, true);
  await select("image/jpeg");
  assert.equal(calls.length, 0);
  await get("analyze").onclick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2], true);
  assert.match(messages[0][1], /Gemini.*\npart.*fixture marking.*unknown rating/);
  assert.equal(get("photo").hidden, true);
});

test("cancel and provider failure leave preview without a recognition claim", async () => {
  for (const response of [null, { ok: false, json: async () => ({ error: "unavailable" }) }]) {
    const { get, select, messages } = fixture(response);
    await select("image/png");
    await get("analyze").onclick();
    assert.equal(get("photo").hidden, false);
    assert.deepEqual(messages, response ? [["assistant", "unavailable", true]] : []);
  }
});
