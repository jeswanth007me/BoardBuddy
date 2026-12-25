// Offline-only Studio. No media is attached to session control requests.
(() => {
  const get = id => document.querySelector("#local-" + id);
  const video = get("video"), preview = get("preview"), mic = get("mic");
  const source = get("source"), frames = get("frames"), selection = get("selection");
  const start = get("start"), stop = get("stop"), voice = get("voice");
  const tone = get("tone"), cut = get("cut"), count = get("count");
  const duration = document.querySelector('meta[name="offline-minutes"]')?.content === "10" ? 600000 : 120000;
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  let laptop = null, current = null;
  mic.checked = frames.checked = false;

  const status = document.querySelector("#live-status");
  const conversation = typeof LiveConversation === "function" ? new LiveConversation() : null;
  const stopCheck = typeof bindSpeakerCheck === "function" ? bindSpeakerCheck(() => current) : () => {};
  const refreshAudio = bindStudioAudio({ mic, start, stop, current: () => current, tone });

  async function control(action, fields, retry = true) {
    const response = await fetch("/api/live/session", {
      method: "POST", redirect: "error", keepalive: action === "stop",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ action, ...fields }), signal: AbortSignal.timeout(5000),
    });
    if (action === "stop" && response.status === 409 && retry) return control(action, fields, false);
    if (!response.ok) throw Error();
    return response.json();
  }

  function revoke(message = "No camera included") {
    if (current?.selected) {
      current.selected = current.lastPhoneFrame = null;
      current.engine.revokeFrames();
    }
    frames.checked = false;
    selection.textContent = message;
  }

  function release(stream) {
    stream?.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
  }

  function closeLaptop(message = "Laptop camera off") {
    if (current?.selected === "laptop") revoke();
    if (laptop) {
      clearTimeout(laptop.expiry);
      clearInterval(laptop.poll);
      release(laptop.stream);
      laptop = null;
    }
    video.srcObject = null;
    video.hidden = true;
    preview.textContent = "Preview laptop camera";
    get("camera").textContent = message;
  }

  preview.addEventListener("click", async () => {
    if (laptop) return closeLaptop();
    if (document.hidden) return;
    const request = laptop = {};
    request.expiry = setTimeout(() => { if (laptop === request) closeLaptop(); }, duration);
    request.poll = setInterval(async () => {
      if (request.checking || laptop !== request) return;
      request.checking = true;
      try {
        const result = await fetch("/api/offline/presence", {
          cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000),
        });
        if (!result.ok || (await result.json()).active !== true) throw Error();
      } catch {
        if (laptop === request) finish("Session unavailable · Microphone off");
      } finally { request.checking = false; }
    }, 3000);
    preview.textContent = "Stop laptop camera";
    get("camera").textContent = "Camera permission pending";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      if (laptop !== request) return release(stream);
      request.stream = stream;
      for (const track of stream.getVideoTracks()) {
        track.onended = () => { if (laptop === request) closeLaptop(); };
      }
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (laptop === request) {
        request.ready = true;
        get("camera").textContent = "Laptop camera on · Local preview";
      }
    } catch {
      if (laptop === request) closeLaptop("Laptop camera off · Check camera permissions");
    }
  });

  function selectedElement(run) {
    if (!frames.checked || run.selected !== source.value) return null;
    if (run.selected === "phone") return window.boardBuddyPhoneSource?.();
    return run.selected === "laptop" && laptop?.ready ? video : null;
  }

  function offer(run) {
    if (!run.selected || !inSync(run)) return;
    const element = selectedElement(run);
    if (!element) return revoke("Camera unavailable · Connect the selected camera and opt in again");
    if (run.selected === "phone") {
      if (!element.dataset.frameId || run.lastPhoneFrame === element.dataset.frameId) return;
      run.lastPhoneFrame = element.dataset.frameId;
    }
    run.engine.offerFrame(element);
  }

  frames.addEventListener("change", () => {
    const run = current;
    if (!run?.ready || document.hidden || !frames.checked) return revoke();
    run.selected = source.value;
    if (!selectedElement(run)) return revoke("Start the selected preview first, then opt in again");
    if (!run.engine.allowFrames()) return revoke("Local camera test unavailable");
    selection.textContent = run.selected === "phone" ? "Testing phone frames locally" : "Testing laptop frames locally";
    offer(run);
  });
  source.addEventListener("change", () => revoke());
  // Offer a fresh phone image immediately instead of waiting for the next UI tick.
  // OfflineFrames still throttles selection and replaces any pending image.
  window.addEventListener("boardbuddy-phone-frame", () => {
    if (current?.ready && current.selected === "phone") offer(current);
  });
  window.addEventListener("boardbuddy-phone-ended", () => {
    if (current?.selected === "phone") revoke("Phone disconnected · Pair again and opt in to include frames");
  });

  function stopGrant(id) {
    if (id) control("stop", { id }).catch(() => {});
  }

  function finish(message = "Microphone off") {
    stopCheck();
    revoke();
    closeLaptop();
    const run = current;
    current = null;
    if (run) {
      clearInterval(run.timer);
      clearTimeout(run.expiry);
      run.audio.stop();
      run.engine.stop();
      stopGrant(run.id);
    }
    mic.checked = false;
    start.disabled = stop.disabled = frames.disabled = tone.disabled = cut.disabled = true;
    status.setAttribute("data-state", "disconnected");
    conversation?.finish();
    voice.textContent = message;
    count.textContent = "";
    refreshAudio();
    window.dispatchEvent(new Event("boardbuddy-media-stop"));
  }

  function view() {
    return { project: activeProjectId, step: currentStepIndex };
  }

  async function refreshLesson(run) {
    const requested = view();
    const context = await control("context", { id: run.id, ...requested });
    if (current !== run) return;
    if (requested.project !== activeProjectId || requested.step !== currentStepIndex) return;
    if (!run.engine.updateLesson(context.lesson)) throw Error();
    run.view = requested;
    run.stage = context.lesson.stage;
  }

  function inSync(run) {
    return !run.view || (run.view.project === activeProjectId && run.view.step === currentStepIndex);
  }

  async function check(run) {
    if (run.checking) return;
    run.checking = true;
    try {
      if (run.view) return await refreshLesson(run);
      const state = await control("check", { id: run.id });
      if (current === run && (state.active !== true || state.camera !== false)) finish("Session ended · Microphone off");
    } catch {
      if (current === run) finish("Session unavailable · Microphone off");
    } finally {
      run.checking = false;
    }
  }

  start.addEventListener("click", async () => {
    if (current || document.hidden || !mic.checked) return;
    stopCheck();
    const run = current = { audio: new LiveAudio({ maxQueueMs: 1500 }), chunks: 0, frames: 0, ticks: 0 };
    run.updateStatus = () => { if (run.muted || run.audio.blocked) stopCheck(); };
    run.audio.onOutputChange = () => {
      if (current !== run) return;
      run.updateStatus();
      refreshAudio();
    };
    const fail = () => { if (current === run) finish("Check session and permissions · Microphone off"); };
    run.engine = new LiveEngine({
      onTranscript(event) {
        if (current === run && run.ready && inSync(run)) conversation?.receive(event);
      },
      onFrame() { if (current === run && run.selected && selectedElement(run)) run.frames++; },
      onAudio(bytes) { if (current === run && run.ready && !run.muted) run.audio.play(bytes); },
      onInterrupt() { run.audio.interrupt(); },
      onDisconnect: fail,
    });
    start.disabled = true;
    stop.disabled = false;
    refreshAudio();
    status.setAttribute("data-state", "connecting");
    voice.textContent = "Connecting locally · Microphone pending";
    run.expiry = setTimeout(() => { if (current === run) finish("Test expired · Microphone off"); }, duration);
    try {
      await run.audio.start(bytes => {
        if (current === run && run.ready && inSync(run) && mic.checked && run.engine.sendAudio(bytes)) run.chunks++;
      }, fail, async () => {
        const grant = await control("start", { microphone: true, camera: false });
        run.id = grant.id;
        if (current !== run) {
          stopGrant(run.id);
          throw Error();
        }
        if (!grant.id || grant.transport !== "mock" || grant.camera !== false ||
            grant.microphone !== true || !mic.checked) throw Error();
        if (typeof activeProjectId !== "undefined") {
          await import("./live-transport.js");
          const requested = view();
          const context = await control("context", { id: run.id, ...requested });
          if (current !== run || !mic.checked || !context.instruction) throw Error();
          run.engine.createTransport = () => LiveEngine.studioTransport(run.engine, context.instruction);
          await run.engine.start(grant.model);
          run.view = requested;
          if (!inSync(run) || !run.engine.updateLesson(context.lesson)) throw Error();
          run.stage = context.lesson.stage;
        } else {
          await run.engine.start(grant.model);
        }
        if (current !== run) throw Error();
        run.timer = setInterval(() => {
          if (current !== run) return;
          if (++run.ticks % 3 === 0 || !inSync(run)) check(run);
          if (!inSync(run)) return;
          if (!run.ready) return;
          offer(run);
          count.textContent = run.chunks + " audio chunks · " + run.frames + " selected frames" +
            (run.stage ? " · " + run.stage + (run.view.step ? " · Step " + run.view.step : "") : "");
        }, 1000);
      });
      if (current !== run) return;
      run.ready = true;
      refreshAudio();
      cut.disabled = frames.disabled = false;
      status.setAttribute("data-state", "listening");
      voice.textContent = "Microphone on · Local test";
    } catch { fail(); }
  });

  tone.addEventListener("click", () => {
    if (!current?.ready || current.muted) return;
    stopCheck();
    const bytes = new Uint8Array(48000);
    const pcm = new DataView(bytes.buffer);
    for (let i = 0; i < 24000; i++) pcm.setInt16(i * 2, Math.round(1200 * Math.sin(2 * Math.PI * 330 * i / 24000)), true);
    current.audio.interrupt();
    current.audio.play(bytes);
  });
  cut.addEventListener("click", () => { stopCheck(); current?.audio.interrupt(); });
  mic.addEventListener("change", () => {
    if (!mic.checked) finish();
    start.disabled = !mic.checked || !!current;
    refreshAudio();
  });
  stop.addEventListener("click", () => finish());
  document.querySelector(".logout-form").addEventListener("submit", () => finish());
  for (const event of ["pagehide", "boardbuddy-signout", "offline"]) window.addEventListener(event, () => finish());
  document.addEventListener("visibilitychange", () => { if (document.hidden) finish(); });
})();
