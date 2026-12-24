// Local Studio only. Consent, capture and teardown stay with the session owner.
function bindStudioAudio({ mic, start, stop, current, tone }) {
  const input = document.querySelector("#audio-mic-btn");
  const output = document.querySelector("#audio-speaker-btn");
  const hint = document.querySelector("#audio-hint");

  function refresh() {
    const run = current();
    const ready = Boolean(run?.ready);
    const audible = ready && !run.muted;
    input.disabled = false;
    input.setAttribute("aria-pressed", String(ready));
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
    if (!mic.checked) return mic.focus();
    return start.click();
  });
  output.addEventListener("click", () => {
    const run = current();
    if (!run?.ready) return;
    run.muted = !run.muted;
    if (run.muted) run.audio.interrupt();
    refresh();
  });
  refresh();
  return refresh;
}
