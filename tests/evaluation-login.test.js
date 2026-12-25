const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "static", "evaluation-login.js"),
  "utf8",
);

function runLogin(hash, fetchImpl) {
  const status = { hidden: false };
  const error = { hidden: true };
  const location = {
    hash,
    pathname: "/login",
    search: "",
    destination: "",
    replace(url) {
      this.destination = url;
    },
  };
  const history = { replaced: "" };
  const calls = [];
  vm.runInNewContext(source, {
    document: {
      querySelector(selector) {
        if (selector === "#launch-login-status") return status;
        if (selector === "#launch-login-error") return error;
        if (selector === 'meta[name="csrf-token"]') return { content: "csrf-value" };
        return null;
      },
    },
    location,
    history: {
      replaceState(_state, _title, url) {
        history.replaced = url;
      },
    },
    URLSearchParams,
    fetch(url, options) {
      calls.push({ url, options, historyAtRequest: history.replaced });
      return fetchImpl(url, options);
    },
  });
  return { status, error, location, history, calls };
}

test("redeems the fragment once, strips it before POST, and redirects to Studio", async () => {
  const ticket = "A".repeat(43);
  const state = runLogin(`#ticket=${ticket}`, async () => ({
    ok: true,
    json: async () => ({ next: "/monitor" }),
  }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.history.replaced, "/login");
  assert.equal(state.calls.length, 1);
  assert.equal(state.calls[0].url, "/api/evaluation/login");
  assert.equal(state.calls[0].historyAtRequest, "/login");
  assert.equal(state.calls[0].options.headers["X-CSRF-Token"], "csrf-value");
  assert.deepEqual(JSON.parse(state.calls[0].options.body), { ticket });
  assert.equal(state.location.destination, "/monitor");
});

test("missing and rejected links fail closed without exposing details", async () => {
  const missing = runLogin("", async () => assert.fail("fetch must not run"));
  assert.equal(missing.calls.length, 0);
  assert.equal(missing.error.hidden, false);

  const rejected = runLogin(`#ticket=${"B".repeat(43)}`, async () => ({ ok: false }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rejected.error.hidden, false);
  assert.equal(rejected.location.destination, "");
});
