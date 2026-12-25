// Local simulation only. Session control requests never carry media.
(() => {
  const mic = document.querySelector("#live-mic");
  const camera = document.querySelector("#live-camera");
  const start = document.querySelector("#live-start");
  const stop = document.querySelector("#live-stop");
  const status = document.querySelector("#live-status");
  const count = document.querySelector("#live-count");
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  let current = null;
  mic.checked = camera.checked = false;

  const refreshAudio = bindStudioAudio({ mic, start, stop, current: () => current });

  async function control(action, fields, retry = true) {
    const response = await fetch("/api/live/session", {
      method: "POST", redirect: "error", keepalive: action === "stop",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ action, ...fields }),
      signal: AbortSignal.timeout(5000),
    });
    // A concurrent camera revocation can win Flask's optimistic session write.
    if (action === "stop" && response.status === 409 && retry) return control(action, fields, false);
    if (!response.ok) throw new Error("Session unavailable");
    return response.json();
  }

  function finish(run, message = "Disconnected") {
    if (!run || current !== run) return;
    current = null;
    clearTimeout(run.expiry);
    clearInterval(run.timer);
    run.audio.stop();
    run.engine.stop();
    if (run.id) control("stop", { id: run.id }).catch(() => {});
    mic.checked = camera.checked = false;
    camera.disabled = false;
    start.disabled = stop.disabled = true;
    status.setAttribute("data-state", "disconnected");
    status.textContent = message + " · Microphone off · Camera off";
    count.textContent = "";
    refreshAudio();
  }

  function indicate(run) {
    status.setAttribute("data-state", "listening");
    status.textContent = "Local mock connected · Microphone on · Camera " +
      (run.camera ? "enabled for local counting" : "off");
  }

  async function check(run) {
    if (run.checking || current !== run) return;
    run.checking = true;
    try {
      const result = await control("check", { id: run.id });
      if (current !== run) return;
      if (!result.active) return finish(run);
      if (!result.camera && run.camera) {
        run.camera = false;
        camera.checked = false;
        camera.disabled = true;
        if (run.ready) indicate(run);
      }
    } catch {
      finish(run, "Authorization lost");
    } finally {
      run.checking = false;
    }
  }

  start.addEventListener("click", async () => {
    if (current || !mic.checked || document.hidden) return;
    const run = current = { audio: new LiveAudio(), camera: camera.checked, chunks: 0, frames: 0, ticks: 0 };
    const failed = () => finish(run, "Test ended. Check permissions and reconnect manually");
    run.engine = new LiveEngine({
      onAudio: bytes => { if (current === run && run.ready && !run.muted) run.audio.play(bytes); },
      onInterrupt: () => run.audio.interrupt(),
      onDisconnect: failed,
    });
    start.disabled = camera.disabled = true;
    stop.disabled = false;
    refreshAudio();
    status.setAttribute("data-state", "connecting");
    status.textContent = "Connecting locally · Microphone pending · Camera off";
    run.expiry = setTimeout(() => finish(run, "Test expired"), 120000);
    try {
      await run.audio.start(bytes => {
        if (current === run && run.ready && mic.checked && run.engine.sendAudio(bytes)) run.chunks++;
      }, failed, async () => {
        const grant = await control("start", { microphone: true, camera: run.camera });
        run.id = grant.id;
        if (current !== run) {
          if (run.id) control("stop", { id: run.id }).catch(() => {});
          throw new Error("Cancelled");
        }
        if (!run.id || grant.transport !== "mock" || grant.microphone !== true ||
            grant.camera !== run.camera || !mic.checked) throw new Error("Unauthorized");
        camera.disabled = !run.camera;
        await run.engine.start(grant.model);
        if (current !== run) throw new Error("Cancelled");
        run.timer = setInterval(() => {
          if (current !== run) return;
          if (++run.ticks % 3 === 0) check(run);
          if (!run.ready) return;
          // Only observe a sequence number. No access to pixels or the consent workflow.
          if (run.camera && camera.checked && currentRelayState === "live" && shownSeq && shownSeq !== run.last) {
            run.last = shownSeq;
            run.frames++;
          }
          count.textContent = run.chunks + " audio chunks · " + run.frames + " phone frames observed";
        }, 1000);
      });
      if (current !== run) return;
      run.ready = true;
      refreshAudio();
      camera.disabled = !run.camera;
      indicate(run);
    } catch {
      failed();
    }
  });

  mic.addEventListener("change", () => {
    if (!mic.checked) finish(current);
    start.disabled = !mic.checked || Boolean(current);
    refreshAudio();
  });
  camera.addEventListener("change", () => {
    const run = current;
    if (!run || camera.checked) return;
    run.camera = false;
    camera.disabled = true;
    if (run.ready) indicate(run);
    control("remove_camera", { id: run.id }).catch(() => finish(run));
  });
  stop.addEventListener("click", () => finish(current));
  document.querySelector(".logout-form").addEventListener("submit", () => finish(current));
  for (const event of ["pagehide", "boardbuddy-signout", "offline"]) {
    window.addEventListener(event, () => finish(current));
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) finish(current); });
})();
