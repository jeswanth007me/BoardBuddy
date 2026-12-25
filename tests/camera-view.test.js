const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const script = readFileSync(require.resolve("../static/camera-view.js"), "utf8");

function setup(enabled = true) {
  const button = cameraFit => ({
    dataset: { cameraFit }, setAttribute(key, value) { this[key] = value; },
    addEventListener(type, handler) { this[type] = handler; }, focus() {},
  });
  const fit = button("fit"), fill = button("fill"), fullscreen = button(), feedback = {};
  const controls = {
    querySelectorAll: () => [fit, fill],
    querySelector: key => key === "#camera-fullscreen" ? fullscreen : feedback,
  };
  const view = {
    dataset: { fit: "fit" },
    append(node) { node.inside = true; },
    after(node) { node.inside = false; },
    async requestFullscreen() { document.fullscreenElement = view; document.fullscreenchange(); },
  };
  const document = {
    fullscreenEnabled: enabled,
    querySelector: key => key === "#camera-view" ? view : controls,
    addEventListener(type, handler) { this[type] = handler; },
    async exitFullscreen() { document.fullscreenElement = null; document.fullscreenchange(); },
  };
  vm.runInNewContext(script, { document });
  return { view, document, controls, fit, fill, fullscreen, feedback };
}

test("Fit and Fill survive fullscreen entry, exit and browser Escape", async () => {
  const { view, document, controls, fit, fill, fullscreen } = setup();
  fill.click();
  assert.equal(view.dataset.fit, "fill");
  assert.equal(fit["aria-pressed"], "false");
  assert.equal(fill["aria-pressed"], "true");
  await fullscreen.click();
  assert.equal(controls.inside, true);
  assert.equal(fullscreen.textContent, "Exit fullscreen");
  assert.equal(view.dataset.fit, "fill");
  fit.click();
  await document.exitFullscreen();
  assert.equal(view.dataset.fit, "fit");
  assert.equal(controls.inside, false);
  assert.equal(fullscreen["aria-pressed"], "false");
  await fullscreen.click();
  await fullscreen.click();
  assert.equal(document.fullscreenElement, null);
});

test("fullscreen failure preserves framing and never exposes browser errors", async () => {
  const unsupported = setup(false);
  assert.equal(unsupported.fullscreen.disabled, true);
  unsupported.fill.click();
  assert.equal(unsupported.view.dataset.fit, "fill");
  const { view, feedback, fullscreen } = setup();
  view.requestFullscreen = async () => { throw Error("private"); };
  await fullscreen.click();
  assert.match(feedback.textContent, /unavailable/);
  assert.doesNotMatch(feedback.textContent, /private/);
  assert.equal(view.dataset.fit, "fit");
});
