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
  const preflight = start.dataset?.preflight === "true";
  const monitorLink = preflight && document.querySelector("#lab-monitor");
  const pageOrigin = monitorLink?.origin && window.location
    ? (window.location.origin === monitorLink.origin ? "external" : "different") : null;
  if (pageOrigin && window.location.href !== monitorLink.href) {
    document.querySelector("#lab-route").hidden = false;
  }
  const errors = new Set(["authentication", "csrf", "origin", "consent", "configuration",
    "model", "reservation", "session_changed", "provider_auth", "provider_request",
    "provider_unavailable", "provider_response", "provider_transport", "provider_quota"]);
  let current = null;
  mic.checked = eligible.checked = false;

  async function control(action, fields, summary) {
    const result = await fetch("/api/live/evaluation", {
      method: "POST", redirect: "error", cache: "no-store", keepalive: action === "stop",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf,
        ...(pageOrigin ? { "X-BoardBuddy-Page": pageOrigin } : {}),
        ...(summary ? { "X-Lab-Metrics": JSON.stringify(summary) } : {}) },
      body: JSON.stringify({ action, ...fields }), signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) {
      const body = await result.json().catch(() => null);
      const category = errors.has(body?.error) ? body.error : "http";
      const error = new Error(result.status === 429 ? "quota" : "auth");
      error.detail = category + " · HTTP " + result.status;
      throw error;
    }
    return result.json();
  }

  function revoke(run) {
    control("stop", { id: run.id }, run.summary).catch(() => {});
  }

  function finish(run, reason) {
    if (!run || current !== run) return;
    current = null;
    clearTimeout(run.expiry);
    clearInterval(run.timer);
    run.engine.stop();
    const tracks = run.audio.stream?.getTracks();
    run.audio.stop();
    if (tracks?.length) run.measurements.tracksEnded = tracks.every(t => t.readyState === "ended");
    run.summary = {
      ...run.measurements, micStarted: !!run.ready, cleanupRequested: true,
      end: ["quota", "auth", "connection", "audio", "expired"].includes(reason) ? reason : "stop",
    };
    revoke(run);
    mic.checked = eligible.checked = false;
    model.disabled = false;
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

  // A level threshold estimates activity only. Never gate transmission or retain samples.
  function activeFrame(bytes) {
    if (!bytes.byteLength) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let power = 0;
    for (let i = 0; i + 1 < view.byteLength; i += 2) power += view.getInt16(i, true) ** 2;
    return power > (view.byteLength / 2) * 400 ** 2;
  }

  start.addEventListener("click", async () => {
    if (current || document.hidden || !eligible.checked || !mic.checked) return;
    const fields = { attempt: crypto.randomUUID(), choice: model.value,
      eligible: true, microphone: true, camera: false };
    if (preflight) {
      start.disabled = mic.disabled = eligible.disabled = true;
      status.textContent = "Checking authorization…";
      try {
        const result = await control("start", fields);
        status.textContent = result.preflight === true && result.model === model.selectedOptions[0].dataset.model
          ? "Offline check passed · No token or media" : "Unexpected response";
      } catch (error) {
        status.textContent = "Offline check failed · " + (error.detail || "Network or response error");
        if (pageOrigin === "different") status.textContent += " · Open the private lab link above";
      } finally {
        mic.checked = eligible.checked = mic.disabled = eligible.disabled = false;
      }
      return;
    }
    const run = current = {
      id: fields.attempt, choice: fields.choice, expected: model.selectedOptions[0].dataset.model,
      deadline: Date.now() + 120000, audio: new LiveAudio(), timings: new Map(), measurements: {},
    };
    run.engine = new LiveEngine({
      onAudio(bytes) {
        if (!allowed(run) || !run.ready) return;
        const m = run.measurements;
        const ctx = run.audio.context;
        const queued = Math.max(0, run.audio.nextTime - ctx.currentTime);
        if (!run.audio.play(bytes)) {
          m.dropped = (m.dropped || 0) + 1;
          return;
        }
        m.scheduled = (m.scheduled || 0) + 1;
        if (!run.replyStarted && activeFrame(bytes)) {
          run.replyStarted = true;
          if (run.lastVoice !== undefined) {
            m.estimatedReply = Math.round(performance.now() - run.lastVoice +
              1000 * (queued + (ctx.baseLatency || 0) + (ctx.outputLatency || 0)));
          }
        }
      },
      onInterrupt() {
        run.audio.interrupt();
        if (run.bargeStart !== undefined) {
          run.measurements.estimatedBarge = Math.round(performance.now() - run.bargeStart);
          run.bargeStart = undefined;
        }
      },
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
        run.measurements[name] = Math.round(ms);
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
        if (!allowed(run) || !run.ready || run.reconnecting) return;
        run.engine.sendAudio(bytes);
        if (activeFrame(bytes)) {
          const now = performance.now();
          if (!run.replyStarted) run.lastVoice = now;
          if (run.audio.sources.size && (run.lastActive === undefined || now - run.lastActive > 160)) {
            run.bargeStart = now;
          }
          run.lastActive = now;
        } else if (!run.audio.sources.size) {
          run.bargeStart = undefined;
        }
      }, () => finish(run, "audio"), async () => {
        if (!allowed(run)) throw new Error();
        try {
          const grant = await control("start", fields);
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
          if (error.detail) status.textContent += " · " + error.detail;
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
