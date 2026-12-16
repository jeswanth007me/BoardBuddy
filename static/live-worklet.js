// A 48 kHz context lets each PCM16 sample average exactly three input samples.
class LiveMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sum = this.count = this.offset = this.pending = 0;
    this.frame = new DataView(new ArrayBuffer(640)); // 20 ms, mono 16 kHz
    this.port.onmessage = () => { if (this.pending) this.pending--; };
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.sum += sample;
      if (++this.count < 3) continue;
      const value = Math.round(this.sum * 32768 / 3);
      this.sum = this.count = 0;
      this.frame.setInt16(this.offset, Math.max(-32768, Math.min(32767, value)), true);
      this.offset += 2;
      if (this.offset === this.frame.byteLength) {
        this.offset = 0;
        // Drop excess frames rather than queueing indefinitely behind a busy page.
        if (this.pending < 4) {
          this.pending++;
          this.port.postMessage(this.frame.buffer);
        }
      }
    }
    return true;
  }
}

registerProcessor("boardbuddy-mic", LiveMicProcessor);
