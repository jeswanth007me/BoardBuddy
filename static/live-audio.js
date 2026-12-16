// play() adapts playAudioChunk from faith-ogun/Relay frontend/hooks/useLiveBridge.ts
// at 8fa8af479a352459b7d4ca3ec88ff155aded060b, Apache-2.0.
// BoardBuddy modifications: raw LE bytes, shared context, bounded scheduling and cancellation.
class LiveAudio {
  sources = new Set();
  nextTime = 0;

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
      this.stop();
      onFailure();
    };
    try {
      await context.resume();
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
    } catch {
      if (!active()) return;
      this.stop();
      throw new Error("Microphone unavailable. Check browser permissions.");
    }
  }

  play(bytes) {
    const ctx = this.context;
    if (!ctx || !(bytes instanceof Uint8Array) || !bytes.length || bytes.length % 2 ||
        bytes.length > 48000 || this.sources.size >= 64) return false;
    const start = Math.max(ctx.currentTime, this.nextTime);
    if (start + bytes.length / 48000 > ctx.currentTime + 1) return false;
    const pcm = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const buffer = ctx.createBuffer(1, bytes.length / 2, 24000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      this.sources.delete(source);
    };
    source.start(start);
    this.sources.add(source);
    this.nextTime = start + buffer.duration;
    return true;
  }

  interrupt() {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  stop() {
    const context = this.context;
    this.context = null;
    this.stream?.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
    this.input?.disconnect();
    this.node?.port.close();
    this.node?.disconnect();
    this.stream = this.input = this.node = null;
    this.interrupt();
    context?.close().catch(() => {});
  }
}
