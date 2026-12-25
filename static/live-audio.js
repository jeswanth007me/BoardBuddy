// play() adapts playAudioChunk from faith-ogun/Relay frontend/hooks/useLiveBridge.ts
// at 8fa8af479a352459b7d4ca3ec88ff155aded060b, Apache-2.0.
// BoardBuddy modifications: raw LE bytes, shared context, bounded scheduling and cancellation.
class LiveAudio {
  sources = new Set();
  nextTime = 0;
  lastReject = null;
  #ends = new WeakMap();
  #maxQueue;

  constructor({ maxQueueMs = 1000 } = {}) {
    this.#maxQueue = Number.isFinite(maxQueueMs) && maxQueueMs > 0
      ? Math.min(maxQueueMs, 1500) / 1000 : 1;
  }

  get blocked() {
    return !!this.context && this.context.state !== "running";
  }

  async resumeOutput() {
    const context = this.context;
    if (!context) return false;
    let timer;
    try {
      // Invoke resume synchronously on the Start or Speaker click, before any network work.
      await Promise.race([context.resume(), new Promise(resolve => {
        timer = setTimeout(resolve, 3000);
      })]);
      return this.context === context && !this.blocked;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async start(onChunk, onFailure, authorize) {
    if (this.context) throw new Error("Microphone already started.");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
        !window.AudioContext || !window.AudioWorkletNode) {
      throw new Error("Microphone streaming requires a secure browser with AudioWorklet.");
    }
    const context = this.context = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    const active = () => this.context === context;
    const fail = () => {
      if (!active()) return;
      const cancelled = this.stop();
      onFailure(cancelled);
    };
    try {
      if (!await this.resumeOutput()) throw Error("Playback blocked");
      context.onstatechange = () => {
        if (!active()) return;
        if (this.blocked) this.interrupt();
        this.onOutputChange?.();
      };
      if (active() && authorize) await authorize();
      if (!active()) return;
      if (context.sampleRate !== 48000) throw new Error("Unsupported sample rate.");
      await context.audioWorklet.addModule("/static/live-worklet.js");
      if (!active()) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true }, video: false,
      });
      if (!active()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      stream.getAudioTracks().forEach(track => { track.onended = fail; });
      this.input = context.createMediaStreamSource(stream);
      const node = this.node = new AudioWorkletNode(context, "boardbuddy-mic", {
        channelCount: 1, channelCountMode: "explicit", numberOfOutputs: 0,
      });
      node.onprocessorerror = fail;
      node.port.onmessage = event => {
        if (!active()) return;
        try {
          onChunk(new Uint8Array(event.data));
          if (active()) node.port.postMessage("ack");
        } catch {
          fail();
        }
      };
      this.input.connect(node);
    } catch (error) {
      if (!active()) return;
      this.stop();
      if (error.message === "Playback blocked") throw error;
      throw new Error("Microphone unavailable. Check browser permissions.");
    }
  }

  #reject(reason) {
    this.lastReject = reason;
    return false;
  }

  play(bytes) {
    const ctx = this.context;
    if (!ctx || ctx.state === "closed") return this.#reject("stale");
    if (this.blocked) return this.#reject("blocked");
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length % 2 ||
        bytes.length > 48000) return this.#reject("invalid");

    const now = ctx.currentTime;
    // A busy main thread may not have dispatched all completed sources' ended events.
    if (this.sources.size >= 64) {
      for (const source of this.sources) {
        if (Math.round((this.#ends.get(source) - now) * 24000) <= 0) this.#release(source);
      }
      if (this.sources.size >= 64) return this.#reject("sourceLimit");
    }
    // Limit queued frames without adding a startup delay or rounding up at the cap.
    const queued = Math.round(Math.max(0, this.nextTime - now) * 24000);
    if (queued + bytes.length / 2 > this.#maxQueue * 24000) return this.#reject("overflow");

    let source;
    try {
      const pcm = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const buffer = ctx.createBuffer(1, bytes.length / 2, 24000);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (!this.sources.has(source)) return;
        this.#release(source);
        this.onPlayed?.();
        if (!this.sources.size) this.onDrain?.();
      };
      const start = Math.max(ctx.currentTime, this.nextTime);
      source.start(start);
      this.sources.add(source);
      this.nextTime = start + buffer.duration;
      this.#ends.set(source, this.nextTime);
      this.lastReject = null;
      return true;
    } catch {
      if (source) this.#release(source);
      return this.#reject("scheduleError");
    }
  }

  #release(source) {
    source.onended = null;
    this.sources.delete(source);
    this.#ends.delete(source);
    try { source.disconnect(); } catch { /* Already detached. */ }
  }

  interrupt() {
    const now = this.context?.currentTime ?? 0;
    let cancelled = 0;
    for (const source of this.sources) {
      if (Math.round((this.#ends.get(source) - now) * 24000) > 0) {
        cancelled++;
        try { source.stop(); } catch { /* Disconnect regardless. */ }
      }
      this.#release(source);
    }
    this.nextTime = 0;
    return cancelled;
  }

  stop() {
    const context = this.context;
    const cancelled = this.interrupt();
    this.context = null;
    this.stream?.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
    this.input?.disconnect();
    this.node?.port.close();
    this.node?.disconnect();
    this.stream = this.input = this.node = null;
    if (context) context.onstatechange = null;
    context?.close().catch(() => {});
    return cancelled;
  }
}
