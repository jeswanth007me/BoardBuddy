// Shared Studio controls. Consent, capture and teardown stay with the session owner.
function bindStudioAudio({ mic, start, stop, current, tone, live = false }) {
  const input = document.querySelector("#audio-mic-btn");
  const output = document.querySelector("#audio-speaker-btn");
  const hint = document.querySelector("#audio-hint");

  function refresh() {
    const run = current();
    const ready = Boolean(run?.ready);
    const blocked = ready && run.audio.blocked;
    const audible = ready && !run.muted && !blocked;
    input.disabled = false;
    input.setAttribute("aria-pressed", String(ready));
    if (blocked) {
      output.disabled = false;
      output.title = "Resume playback";
      output.setAttribute("aria-pressed", "false");
      hint.textContent = "Playback paused. Press Speaker to resume and check your device output.";
      if (tone) tone.disabled = true;
      return;
    }
    if (live) {
      input.title = run ? "Stop all media" : start.disabled ? "Review Live permissions" : "Start Gemini Live";
      output.disabled = !ready;
      output.setAttribute("aria-pressed", String(audible));
      output.title = !ready ? "Speaker off" : audible ? "Mute playback" : "Enable playback";
      hint.textContent = ready ? "Speaker " + (audible ? "on" : "muted") + " · Press Microphone to stop all media."
        : run ? "Starting Live. Press Microphone to cancel." : "Microphone and speaker off";
      return;
    }
    input.title = run ? "Stop local test" : mic.checked ? "Start local test" : "Review microphone permission";
    output.disabled = !ready;
    output.setAttribute("aria-pressed", String(audible));
    output.title = !ready ? "Start the local test first" : audible ? "Mute playback" : "Enable playback";
    if (tone) tone.disabled = !audible;
    hint.textContent = ready
      ? "Local test · Speaker " + (audible ? "on" : "muted") + " · Press Microphone to end the test."
      : run ? "Starting locally. Press Microphone to cancel."
      : mic.checked ? "Press Microphone to start the local test."
      : "Allow microphone input before starting the local test.";
  }

  input.addEventListener("click", () => {
    if (current()) return stop.click();
    if (live) {
      document.querySelector("#session-setup-open")?.click();
      return;
    }
    if (!mic.checked) return mic.focus();
    return start.click();
  });
  output.addEventListener("click", async () => {
    const run = current();
    if (!run?.ready) return;
    if (run.audio.blocked) {
      const resumed = await run.audio.resumeOutput();
      if (current() !== run) return;
      run.muted = !resumed;
    } else {
      run.muted = !run.muted;
    }
    if (run.muted) run.audio.interrupt();
    run.updateStatus?.();
    refresh();
  });
  refresh();
  return refresh;
}
