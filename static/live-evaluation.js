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
  const setup = document.querySelector("#session-setup");
  const setupOpen = document.querySelector("#session-setup-open");
  const setupClose = document.querySelector("#session-setup-close");
  const consentStatus = document.querySelector("#session-consent-status");
  const consentSummary = document.querySelector("#session-consent-status > summary");
  const consentReview = document.querySelector("#session-consent-review");
  const lesson = document.querySelector("#lesson-choice");
  const openSetup = () => {
    if (project && !lessonReady()) {
      lesson.open = true;
      status.textContent = "Choose an experiment, confirm your parts and accept the plan before a guided build.";
      if (!project.value) project.focus();
      else if (!accepted.disabled) accepted.focus();
      else lessonParts()[0]?.focus();
      return;
    }
    if (setup && !setup.open && typeof setup.showModal === "function") setup.showModal();
  };
  setupOpen?.addEventListener("click", openSetup);
  consentReview?.addEventListener("click", openSetup);
  setupClose?.addEventListener("click", () => setup?.close());
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  const preflight = start.dataset?.preflight === "true";
  const video = start.dataset?.multimodal === "true";
  const household = video && start.dataset.household === "true";
  const parts = video && !household ? [...document.querySelectorAll('[name="lab-part"]')] : [];
  const project = video && !household && document.querySelector("#eval-project");
  const mode = project && document.querySelector("#eval-mode");
  const goal = project && document.querySelector("#eval-goal");
  const lessonParts = () => parts.filter(input => !project || input.dataset?.project === project.value);
  const step = () => document.querySelector("#step-" + project.value);
  const accepted = project && document.querySelector("#eval-accepted");
  const camera = video && document.querySelector("#eval-camera");
  const disclosure = eligible.dataset.disclosure === "combined" ? eligible : document.querySelector("#eval-disclosure");
  const choices = [mic, eligible];
  if (video) {
    choices.push(camera);
    if (disclosure !== eligible) choices.push(disclosure);
  }
  const enabled = input => input.dataset.media ? input.getAttribute("aria-pressed") === "true" : input.checked;
  const lessonReady = () => !project || (project.value === "" && mode.value === "discover") ||
    (project.value !== "" && accepted.checked && lessonParts().some(input => input.checked));
  const consent = () => choices.every(enabled) && lessonReady();
  const startLabel = preflight ? "Review offline check" : "Start Gemini Live";

  function setPermission(input, allowed) {
    if (!input.dataset.media) {
      input.checked = allowed;
      return;
    }
    input.setAttribute("aria-pressed", String(allowed));
    input.textContent = input.dataset.media + (allowed ? " allowed" : " off");
  }

  function clearChoices() {
    for (const input of choices) setPermission(input, false);
    if (accepted) accepted.checked = false;
    start.disabled = true;
  }

  for (const input of choices) {
    if (input.dataset.media) input.addEventListener("click", () => {
      setPermission(input, !enabled(input));
      input.dispatchEvent(new Event("change"));
    });
  }
  const phone = () => window.boardBuddyPhoneSource?.();
  const fresh = source => source && source === phone() && source.readyState >= 2 &&
    source.dataset.frameId && source.srcObject?.getVideoTracks().some(t => t.readyState === "live" && !t.muted);
  for (const input of parts) input.checked = false;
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
  clearChoices();

  const refreshAudio = !preflight && typeof bindStudioAudio === "function"
    ? bindStudioAudio({ mic, start, stop, current: () => current, live: true }) : () => {};

  function changeLesson(resetParts = false) {
    finish(current);
    if (resetParts) {
      for (const panel of document.querySelectorAll("[data-lesson]")) {
        panel.hidden = panel.dataset.lesson !== project.value;
      }
      for (const input of parts) input.checked = false;
    }
    if (project.value) {
      step().disabled = !lessonParts().every(input => input.checked);
      if (step().disabled || resetParts) step().value = "1";
    }
    accepted.disabled = !project.value || !lessonParts().some(input => input.checked);
    clearChoices();
    if (setupOpen) setupOpen.textContent = startLabel;
    refreshAudio();
  }
  if (project) {
    project.addEventListener("change", () => changeLesson(true));
    mode.addEventListener("change", () => changeLesson());
    goal.addEventListener("input", () => changeLesson());
    for (const panel of document.querySelectorAll("[data-lesson]")) {
      document.querySelector("#step-" + panel.dataset.lesson).addEventListener("change", () => changeLesson());
    }
    changeLesson(true);
  }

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

  // Local counters only. Never include media, device identifiers or new fields in stop headers.
  function playback(run) {
    const ctx = run.audio.context;
    const d = run.output;
    return [ctx?.state || "off", ctx?.sinkId?.type === "none" ? "silent sink" :
      ctx?.sinkId ? "selected output" : "system default", run.muted ? "muted" : "unmuted",
      d.received + " PCM", d.active + " above threshold", d.unsupported + " unsupported",
      d.muted + " muted", d.blocked + " blocked", (run.measurements.stale || 0) + " stale", (run.measurements.scheduled || 0) + " scheduled",
      d.ended + " ended", (run.measurements.dropped || 0) + " dropped",
      Math.round(1000 * Math.max(0, run.audio.nextTime - ctx?.currentTime || 0)) + " ms queued"].join(" · ");
  }

  function finish(run, reason) {
    if (!run || current !== run) return;
    current = null;
    if (setup?.open) setup.close();
    clearTimeout(run.expiry);
    clearInterval(run.timer);
    if (video) {
      clearInterval(run.sample);
      window.dispatchEvent(new Event("boardbuddy-media-stop"));
      for (const input of parts) input.checked = false;
    }
    run.engine.stop();
    const lastOutput = playback(run);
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
    metrics.textContent = (video ? metrics.textContent : [...run.timings.values()].join(" · ")) + " · Last output · " + lastOutput;
    clearChoices();
    model.disabled = false;
    start.disabled = stop.disabled = true;
    const message = reason === "quota" ? "Quota or rate limit reached" :
      reason === "auth" ? "Authorization unavailable" :
      reason === "expired" ? "Time limit reached" :
      reason === "connection" ? "Connection ended" : reason ? "Audio unavailable" : "Disconnected";
    if (project?.value) {
      accepted.disabled = true;
      step().value = "1";
      step().disabled = true;
    }
    refreshAudio();
    if (status.dataset) status.dataset.state = "disconnected";
    status.textContent = message + " · Microphone off · Camera off";
    if (consentStatus?.dataset?.state === "active") {
      consentStatus.dataset.state = "ended";
      consentSummary.textContent = "Session ended · Consent required again";
    }
    if (setupOpen) setupOpen.textContent = startLabel;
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
    metrics.textContent = [...run.timings.values(), ...(video ? [run.frames + " camera frames sent"] : []), playback(run)].join(" · ");
    const playing = run.ready && !run.audio.blocked && !run.muted && run.audio.nextTime > run.audio.context?.currentTime;
    const state = run.reconnecting ? "Reconnecting" : !run.ready ? "Connected to Gemini"
      : playing ? "Speaking" : run.phase || "Listening";
    const phase = !run.ready || run.reconnecting ? "connecting" : playing ? "speaking"
      : run.phase === "Thinking" ? "thinking" : "listening";
    if (status.dataset && status.dataset.state !== phase) status.dataset.state = phase;
    const camera = !video ? "Camera off" : run.frames ? "Sharing phone samples" : "Waiting for first sample";
    const message = state + (run.ready ? " · Microphone on · " : " · Microphone pending · ") + camera;
    if (status.textContent !== message) status.textContent = message;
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
      if (setup?.open) setup.close();
      status.textContent = "Connect the phone and wait for live video before starting.";
      return;
    }
    const expectedModel = model.dataset.model || model.selectedOptions?.[0].dataset.model;
    const fields = { attempt: crypto.randomUUID(), choice: model.value,
      eligible: enabled(eligible), microphone: enabled(mic), camera: video && enabled(camera) };
    if (household) Object.assign(fields, { household: true, disclosure: enabled(disclosure) });
    else if (video) Object.assign(fields, { accepted: !!accepted.checked, disclosure: enabled(disclosure),
      parts: lessonParts().filter(input => input.checked).map(input => input.value) });
    if (project) fields.studio = {
      project: project.value || null, step: project.value ? Number(step().value) : null,
      mode: mode.value, goal: goal.value.trim(),
    };
    if (preflight) {
      start.disabled = mic.disabled = eligible.disabled = true;
      status.textContent = "Checking authorization…";
      try {
        const result = await control("start", fields);
        status.textContent = result.preflight === true && result.model === expectedModel
          ? "Offline check passed · No token or media" : "Unexpected response";
      } catch (error) {
        status.textContent = "Offline check failed · " + (error.detail || "Network or response error");
        if (pageOrigin === "different") status.textContent += " · Open the private lab link above";
      } finally {
        if (setup?.open) setup.close();
        clearChoices();
        mic.disabled = eligible.disabled = false;
        if (project) changeLesson(true);
        if (setupOpen) setupOpen.textContent = startLabel;
      }
      return;
    }
    const run = current = {
      output: { received: 0, active: 0, muted: 0, blocked: 0, ended: 0, unsupported: 0 },
      source, frames: 0, id: fields.attempt, choice: fields.choice, expected: expectedModel,
      deadline: Date.now() + 120000, audio: new LiveAudio({ maxQueueMs: 1500 }), timings: new Map(), measurements: {},
    };
    run.updateStatus = () => { if (current === run) indicate(run); };
    run.audio.onDrain = run.updateStatus;
    run.audio.onPlayed = () => { run.output.ended++; };
    run.audio.onOutputChange = () => {
      if (current !== run) return;
      refreshAudio();
      indicate(run);
    };
    conversation?.clear();
    run.engine = new LiveEngine({
      onTranscript: conversation ? event => {
        if (!allowed(run)) return;
        if (event.interrupted) run.phase = "Interrupted · Listening";
        else if (event.complete) run.phase = "Listening";
        else if (event.output) run.phase = run.muted ? "Replying" : "Listening";
        else if (event.input?.finished) run.phase = "Thinking";
        else if (event.input || event.interim) run.phase = "Listening";
        indicate(run);
        conversation.receive(event);
      } : undefined,
      onFrame() {
        if (video && allowed(run)) {
          run.frames++;
          run.lastVideo = performance.now();
          indicate(run);
        }
      },
      onStale() { if (current === run) count(run, "stale"); },
      onUnsupportedAudio() { run.output.unsupported++; run.updateStatus(); },
      onAudio(bytes) {
        if (!allowed(run)) return;
        run.output.received++;
        const active = activeFrame(bytes);
        if (active) run.output.active++;
        if (run.muted || run.audio.blocked) {
          run.output[run.muted ? "muted" : "blocked"]++;
          return indicate(run);
        }
        if (!run.ready || !run.audio.context) {
          count(run, "stale");
          return indicate(run);
        }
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
        run.phase = "Listening";
        count(run, "scheduled");
        indicate(run);
        m.peakQueueMs = Math.max(m.peakQueueMs || 0, Math.round(1000 * (run.audio.nextTime - ctx.currentTime)));
        if (!run.replyStarted && active) {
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
        run.phase = "Interrupted · Listening";
        indicate(run);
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
        run.updateStatus();
      },
    });
    start.disabled = model.disabled = true;
    stop.disabled = false;
    refreshAudio();
    metrics.textContent = "";
    if (status.dataset) status.dataset.state = "connecting";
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
      refreshAudio();
      if (setup?.open) setup.close();
      if (consentStatus) {
        consentStatus.hidden = false;
        consentStatus.dataset.state = "active";
        consentSummary.textContent = "Session consent active";
      }
      if (setupOpen) setupOpen.textContent = "Review session consent";
      if (video) {
        if (!run.engine.allowFrames()) return finish(run, "connection");
        let last, changed = performance.now();
        run.lastVideo = changed;
        const sample = () => {
          if (!allowed(run)) return;
          indicate(run);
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
    } catch (error) {
      const blocked = current === run && error.message === "Playback blocked";
      finish(run, "audio");
      if (blocked) status.textContent = "Playback blocked. Check site sound and device output. Microphone and camera off.";
    }
  });

  if (video) window.addEventListener("boardbuddy-phone-ended", () => finish(current));
  for (const input of [...choices, ...parts, model, ...(accepted ? [accepted] : [])]) {
    input.addEventListener("change", () => {
      if (project && parts.includes(input)) return changeLesson();
      if (input === accepted && input.checked && lessonReady()) {
        lesson.open = false;
        status.textContent = "Plan accepted · Review permissions to start.";
        setupOpen?.focus?.();
      }
      finish(current);
      start.disabled = !consent();
      if (setupOpen) setupOpen.textContent = startLabel;
      refreshAudio();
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
