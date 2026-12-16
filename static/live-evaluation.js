// Only rendered for the restricted evaluation. No local storage, media uploads to
// Flask, automatic model changes, or raw provider errors in the UI.
(() => {
  const mic = document.querySelector("#eval-mic");
  const eligible = document.querySelector("#eval-eligible");
  const model = document.querySelector("#eval-model");
  const start = document.querySelector("#eval-start");
  const stop = document.querySelector("#eval-stop");
  const status = document.querySelector("#live-status");
  const metrics = document.querySelector("#eval-metrics");
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  let current = null;
  mic.checked = eligible.checked = false;
  model.value = "primary";

  async function control(action, fields) {
    const result = await fetch("/api/live/evaluation", {
      method: "POST", redirect: "error", cache: "no-store", keepalive: action === "stop",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ action, ...fields }), signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw new Error(result.status === 429 ? "quota" : "auth");
    return result.json();
  }

  function revoke(run) {
    control("stop", { id: run.id }).catch(() => {});
  }

  function finish(run, reason) {
    if (!run || current !== run) return;
    current = null;
    clearTimeout(run.expiry);
    clearInterval(run.timer);
    run.engine.stop();
    run.audio.stop();
    revoke(run);
    mic.checked = eligible.checked = false;
    model.disabled = false;
    model.value = "primary";
    start.disabled = stop.disabled = true;
    const message = reason === "quota" ? "Quota or rate limit reached" :
      reason === "auth" ? "Authorization unavailable" :
      reason === "expired" ? "Time limit reached" :
      reason === "connection" ? "Connection ended" : reason ? "Audio unavailable" : "Disconnected";
    status.textContent = message + " · Microphone off · Camera off";
  }

  function allowed(run) {
    if (run !== current) return false;
    if (Date.now() >= run.deadline) finish(run, "expired");
    else if (document.hidden || !mic.checked || !eligible.checked || model.value !== run.choice) finish(run);
    return current === run;
  }

  async function check(run) {
    if (!allowed(run) || run.checking) return;
    run.checking = true;
    try {
      const result = await control("check", { id: run.id });
      if (result.active !== true) finish(run, "auth");
    } catch {
      finish(run, "auth");
    } finally {
      run.checking = false;
    }
  }

  function indicate(run) {
    const state = run.reconnecting ? "Reconnecting" : "Connected to Gemini";
    status.textContent = state + (run.ready ? " · Microphone on" : " · Microphone pending") + " · Camera off";
  }

  start.addEventListener("click", async () => {
    if (current || document.hidden || !eligible.checked || !mic.checked) return;
    const run = current = {
      id: crypto.randomUUID(), choice: model.value, expected: model.selectedOptions[0].dataset.model,
      deadline: Date.now() + 120000, audio: new LiveAudio(), timings: new Map(),
    };
    run.engine = new LiveEngine({
      onAudio(bytes) { if (allowed(run) && run.ready) run.audio.play(bytes); },
      onInterrupt() { run.audio.interrupt(); },
      onDisconnect(reason) { finish(run, reason); },
      onStatus(state) {
        if (!allowed(run)) return;
        run.reconnecting = state === "reconnecting";
        if (run.reconnecting) run.audio.interrupt();
        indicate(run);
      },
      onMetric(name, ms) {
        if (current !== run || !Number.isFinite(ms)) return;
        const label = new Map([["setup", "Setup"], ["firstAudio", "First PCM sent to first reply audio"], ["interruption", "Local playback cancellation"]]).get(name);
        if (!label) return;
        run.timings.set(label, label + " " + Math.round(ms) + " ms");
        metrics.textContent = [...run.timings.values()].join(" · ");
      },
    });
    start.disabled = model.disabled = true;
    stop.disabled = false;
    metrics.textContent = "";
    status.textContent = "Connecting · Microphone pending · Camera off";
    run.expiry = setTimeout(() => finish(run, "expired"), 120000);
    try {
      await run.audio.start(bytes => {
        if (allowed(run) && run.ready && !run.reconnecting) run.engine.sendAudio(bytes);
      }, () => finish(run, "audio"), async () => {
        if (!allowed(run)) throw new Error();
        try {
          const grant = await control("start", {
            attempt: run.id, choice: run.choice, eligible: true, microphone: true, camera: false,
          });
          if (!allowed(run)) {
            revoke(run);
            throw new Error();
          }
          if (grant.id !== run.id || grant.transport !== "gemini" || grant.model !== run.expected ||
              grant.setup?.model !== "models/" + run.expected || typeof grant.token !== "string" ||
              !grant.token.startsWith("auth_tokens/") || grant.seconds !== 120) throw new Error("auth");
          run.timer = setInterval(() => check(run), 3000);
          await run.engine.start(grant.model, { token: grant.token, setup: grant.setup });
          if (!allowed(run)) throw new Error();
        } catch (error) {
          finish(run, error.message || "connection");
          throw error;
        }
      });
      if (!allowed(run)) return;
      run.ready = true;
      indicate(run);
    } catch {
      finish(run, "audio");
    }
  });

  for (const input of [mic, eligible, model]) {
    input.addEventListener("change", () => {
      finish(current);
      start.disabled = !(mic.checked && eligible.checked);
    });
  }
  stop.addEventListener("click", () => finish(current));
  document.querySelector(".logout-form").addEventListener("submit", () => finish(current));
  for (const event of ["pagehide", "boardbuddy-signout", "offline"]) {
    window.addEventListener(event, () => finish(current));
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) finish(current); });
})();
