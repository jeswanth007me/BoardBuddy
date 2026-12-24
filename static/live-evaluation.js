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
  const video = start.dataset?.multimodal === "true";
  const household = video && start.dataset.household === "true";
  const parts = video && !household ? [...document.querySelectorAll('[name="lab-part"]')] : [];
  const required = household ? ["camera", "disclosure"] : ["camera", "disclosure", "accepted"];
  const extra = video ? required.map(id => document.querySelector("#eval-" + id)) : [];
  const choices = [mic, eligible, ...extra];
  const consent = () => choices.every(input => input.checked) && (!video || household || parts.some(input => input.checked));
  const phone = () => window.boardBuddyPhoneSource?.();
  const fresh = source => source && source === phone() && source.readyState >= 2 &&
    source.dataset.frameId && source.srcObject?.getVideoTracks().some(t => t.readyState === "live" && !t.muted);
  for (const input of [...extra, ...parts]) input.checked = false;
  const monitorLink = preflight && document.querySelector("#lab-monitor");
  const pageOrigin = monitorLink?.origin && window.location
    ? (window.location.origin === monitorLink.origin ? "external" : "different") : null;
  if (pageOrigin && window.location.href !== monitorLink.href) {
    document.querySelector("#lab-route").hidden = false;
  }
  const errors = new Set(["authentication", "csrf", "origin", "consent", "configuration",
    "model", "reservation", "session_changed", "provider_auth", "provider_request",
    "provider_unavailable", "provider_response", "provider_transport", "provider_quota"]);
  const conversation = typeof LiveConversation === "function" ? new LiveConversation() : null;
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

  function count(run, name, amount = 1) {
    if (amount > 0) run.measurements[name] = (run.measurements[name] || 0) + amount;
  }

  function finish(run, reason) {
    if (!run || current !== run) return;
    current = null;
    clearTimeout(run.expiry);
    clearInterval(run.timer);
    if (video) {
      clearInterval(run.sample);
      window.dispatchEvent(new Event("boardbuddy-media-stop"));
      for (const input of [...extra, ...parts]) input.checked = false;
    }
    run.engine.stop();
    const tracks = run.audio.stream?.getTracks();
    count(run, "stopChunks", run.audio.stop() || 0);
    if (tracks?.length) run.measurements.tracksEnded = tracks.every(t => t.readyState === "ended");
    run.summary = {
      ...run.measurements, micStarted: !!run.ready, cleanupRequested: true,
      end: ["quota", "auth", "connection", "audio", "expired"].includes(reason) ? reason : "stop",
    };
    revoke(run);
    conversation?.finish();
    if (video) {
      metrics.textContent = [...run.timings.values(), run.frames + " camera frames sent",
        (run.micSent || 0) + " microphone chunks sent", (run.measurements.scheduled || 0) +
        " reply chunks scheduled", (run.measurements.dropped || 0) + " dropped"].join(" · ");
    }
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
    else if (document.hidden || !consent() || model.value !== run.choice || (video && !fresh(run.source))) finish(run);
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
    status.textContent = state + (run.ready ? " · Microphone on" : " · Microphone pending") + (video ? " · Phone camera · " + (run.frames || 0) + " frames sent" : " · Camera off");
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
    if (current || document.hidden || !consent()) return;
    const source = video && !preflight ? phone() : null;
    if (video && !preflight && !fresh(source)) {
      status.textContent = "Connect the phone and wait for live video before starting.";
      return;
    }
    const fields = { attempt: crypto.randomUUID(), choice: model.value,
      eligible: true, microphone: true, camera: video };
    if (household) Object.assign(fields, { household: true, disclosure: true });
    else if (video) Object.assign(fields, { accepted: true, disclosure: true,
      parts: parts.filter(input => input.checked).map(input => input.value) });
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
        for (const input of [...extra, ...parts]) input.checked = false;
        start.disabled = true;
      }
      return;
    }
    const run = current = {
      source, frames: 0, id: fields.attempt, choice: fields.choice, expected: model.selectedOptions[0].dataset.model,
      deadline: Date.now() + 120000, audio: new LiveAudio({ maxQueueMs: 1500 }), timings: new Map(), measurements: {},
    };
    conversation?.clear();
    run.engine = new LiveEngine({
      onTranscript: conversation ? event => {
        if (allowed(run)) conversation.receive(event);
      } : undefined,
      onFrame() {
        if (video && allowed(run)) {
          run.frames++;
          run.lastVideo = performance.now();
          indicate(run);
        }
      },
      onStale() { if (current === run) count(run, "stale"); },
      onAudio(bytes) {
        if (!allowed(run)) return;
        if (!run.ready || !run.audio.context) return count(run, "stale");
        const m = run.measurements;
        const ctx = run.audio.context;
        const queued = Math.max(0, run.audio.nextTime - ctx.currentTime);
        if (!run.audio.play(bytes)) {
          const reason = run.audio.lastReject;
          count(run, reason);
          if (reason !== "stale") count(run, "dropped");
          if (reason === "scheduleError" || reason === "invalid") finish(run, "audio");
          return;
        }
        count(run, "scheduled");
        m.peakQueueMs = Math.max(m.peakQueueMs || 0, Math.round(1000 * (run.audio.nextTime - ctx.currentTime)));
        if (!run.replyStarted && activeFrame(bytes)) {
          run.replyStarted = true;
          if (run.lastVoice !== undefined) {
            m.estimatedReply = Math.round(performance.now() - run.lastVoice +
              1000 * (queued + (ctx.baseLatency || 0) + (ctx.outputLatency || 0)));
          }
        }
      },
      onInterrupt(reason) {
        if (current !== run || reason === "recovery") return;
        const cancelled = run.audio.interrupt();
        count(run, "interrupts");
        count(run, "interruptChunks", cancelled || 0);
        if (cancelled && run.bargeStart !== undefined) {
          run.measurements.estimatedBarge = Math.round(performance.now() - run.bargeStart);
        }
        run.bargeStart = undefined;
      },
      onDisconnect(reason) { finish(run, reason); },
      onStatus(state) {
        if (!allowed(run)) return;
        run.reconnecting = state === "reconnecting";
        if (run.reconnecting) {
          run.bargeStart = undefined;
          count(run, "recoveryChunks", run.audio.interrupt() || 0);
        }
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
    status.textContent = video ? "Connecting · Phone preview only" : "Connecting · Microphone pending · Camera off";
    run.expiry = setTimeout(() => finish(run, "expired"), 120000);
    try {
      await run.audio.start(bytes => {
        if (!allowed(run) || !run.ready || run.reconnecting) return;
        if (!run.engine.sendAudio(bytes)) return count(run, "micSkipped");
        run.micSent = (run.micSent || 0) + 1;
        if (activeFrame(bytes)) {
          const now = performance.now();
          if (!run.replyStarted) run.lastVoice = now;
          if (run.audio.nextTime > run.audio.context.currentTime && (run.lastActive === undefined || now - run.lastActive > 160)) {
            run.bargeStart = now;
          }
          run.lastActive = now;
        } else if (run.audio.nextTime <= run.audio.context.currentTime) {
          run.bargeStart = undefined;
        }
      }, cancelled => {
        count(run, "stopChunks", cancelled || 0);
        finish(run, "audio");
      }, async () => {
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
          const options = { token: grant.token, setup: grant.setup };
          if (video) {
            if (grant.video !== true || grant.model !== "gemini-4-live" || grant.setup.sessionResumption) throw Error("auth");
            Object.assign(options, { video: true, videoAllowed: () => allowed(run) && run.ready });
          }
          await run.engine.start(grant.model, options);
          if (!allowed(run)) throw new Error();
        } catch (error) {
          finish(run, error.message || "connection");
          if (error.detail) status.textContent += " · " + error.detail;
          throw error;
        }
      });
      if (!allowed(run)) return;
      run.ready = true;
      if (video) {
        if (!run.engine.allowFrames()) return finish(run, "connection");
        let last, changed = performance.now();
        run.lastVideo = changed;
        const sample = () => {
          if (!allowed(run)) return;
          if (performance.now() - run.lastVideo >= 6000) return finish(run, "connection");
          if (last === source.dataset.frameId) {
            if (performance.now() - changed >= 3500) finish(run, "connection");
            return;
          }
          changed = performance.now();
          last = source.dataset.frameId;
          run.engine.offerFrame(source);
        };
        run.sample = setInterval(sample, 250);
        sample();
      }
      indicate(run);
    } catch {
      finish(run, "audio");
    }
  });

  if (video) window.addEventListener("boardbuddy-phone-ended", () => finish(current));
  for (const input of [...choices, ...parts, model]) {
    input.addEventListener("change", () => {
      finish(current);
      start.disabled = !consent();
    });
  }
  stop.addEventListener("click", () => finish(current));
  function leave() {
    finish(current);
    conversation?.clear();
  }
  document.querySelector(".logout-form").addEventListener("submit", leave);
  for (const event of ["pagehide", "boardbuddy-signout"]) window.addEventListener(event, leave);
  window.addEventListener("offline", () => finish(current));
  document.addEventListener("visibilitychange", () => { if (document.hidden) finish(current); });
})();
