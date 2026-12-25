// Offline Studio only. No capture, remote transport or session grant.
function bindSpeakerCheck(current) {
  const studio = document.querySelector("#speaker-check");
  const reference = document.querySelector("#speaker-reference");
  const result = document.querySelector("#speaker-result");
  let cancel;

  function fixture(index) {
    // Three identical 600 Hz beeps, each spanning three 144 ms packets.
    const bytes = new Uint8Array(3456 * 2);
    const pcm = new DataView(bytes.buffer);
    for (let i = 0; i < 3456; i++) {
      const t = ((index % 3) * 3456 + i) / 24000;
      const envelope = Math.max(0, Math.min(1, t / .01, (.32 - t) / .01));
      pcm.setInt16(i * 2, Math.round(5200 * envelope * Math.sin(2 * Math.PI * 600 * t)), true);
    }
    return { inlineData: { mimeType: "audio/pcm;rate=24000", data: btoa(String.fromCharCode(...bytes)) } };
  }

  async function test(rate) {
    if (cancel) return;
    const run = current();
    if (run && (!run.ready || run.muted || run.audio.blocked)) {
      result.textContent = "Wait for the microphone, then enable Speaker.";
      return;
    }
    // Reuse the real offline capture graph without resuming it or changing its route.
    const shared = run && rate === 48000;
    const audio = shared ? run.audio : new LiveAudio({ maxQueueMs: 1500 });
    const transport = shared ? run.engine.session?.transport : new MockLiveTransport();
    if (shared && (!(transport instanceof MockLiveTransport) || !run.engine.session.offline)) return;
    const path = shared ? "Microphone context" : "Separate context";
    let engine, meter, poll, timeout, peak = 0, ended = 0, scheduled = 0;
    studio.disabled = reference.disabled = true;
    result.textContent = "Checking speaker…";
    const finish = label => {
      if (cancel !== finish) return;
      cancel = null;
      clearInterval(poll);
      clearTimeout(timeout);
      const ctx = audio.context;
      const route = ctx?.sinkId?.type === "none" ? "silent output" :
        ctx?.sinkId ? "selected output" : "default output";
      result.textContent = [path, label, ctx?.state, (ctx?.sampleRate || rate) + " Hz", route,
        scheduled + " scheduled", ended + " ended", "signal peak " + peak.toFixed(3)].join(" · ");
      engine?.stop();
      if (shared) {
        audio.onPlayed = audio.onDrain = null;
        audio.interrupt();
      } else {
        audio.stop();
      }
      studio.disabled = reference.disabled = false;
    };
    cancel = finish;
    try {
      if (run) run.audio.interrupt();
      if (!shared) {
        audio.context = new AudioContext({ sampleRate: rate, latencyHint: "interactive" });
        if (!await audio.resumeOutput()) return finish("Playback blocked");
      }
      const ctx = audio.context;
      if (cancel !== finish) return;
      meter = ctx.createAnalyser();
      const samples = new Float32Array(meter.fftSize);
      poll = setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        for (const value of samples) peak = Math.max(peak, Math.abs(value));
      }, 40);
      timeout = setTimeout(() => finish("Playback timed out"), 4000);
      audio.onPlayed = () => ended++;
      audio.onDrain = () => finish("Test ended");
      if (!shared) {
        engine = new LiveEngine({
          createTransport: () => transport,
          onAudio: bytes => audio.play(bytes),
          onDisconnect: () => finish("Fixture rejected"),
        });
        await engine.start("offline-speaker");
      }
      if (cancel !== finish) return;
      const parts = Array.from({ length: 9 }, (_, i) => fixture(i));
      transport.receive({ serverContent: { modelTurn: { parts } } });
      scheduled = audio.sources.size;
      // Observe a parallel branch. LiveAudio still connects directly to the destination.
      for (const source of audio.sources) source.connect(meter);
      if (scheduled !== 9) finish("Scheduling failed");
    } catch {
      finish("Audio unavailable");
    }
  }

  studio.addEventListener("click", () => test(48000));
  reference.addEventListener("click", () => test(24000));
  window.addEventListener("pagehide", () => cancel?.("Stopped"));
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancel?.("Stopped"); });
  return () => cancel?.("Stopped");
}
