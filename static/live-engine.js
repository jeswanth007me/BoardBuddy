// Transport boundary uses decoded Gemini Live messages. The default
// transport is local and drops microphone bytes without retaining a recording.
class MockLiveTransport {
  bufferedAmount = 0;

  open(receive, disconnect) {
    this.receive = receive;
    this.disconnect = disconnect;
  }

  send(message) {
    if (message.setup) queueMicrotask(() => this.receive?.({ setupComplete: {} }));
  }

  close() {
    this.receive = this.disconnect = null;
  }
}

class LiveEngine {
  #frames;

  constructor({ onFrame, onTranscript, onAudio, onUnsupportedAudio, onInterrupt, onStale, onDisconnect, onStatus, onMetric, createTransport = () => new MockLiveTransport() }) {
    this.onFrame = onFrame;
    this.onTranscript = onTranscript;
    this.onStatus = onStatus;
    this.onMetric = onMetric;
    this.createTransport = createTransport;
    this.onAudio = onAudio;
    this.onUnsupportedAudio = onUnsupportedAudio;
    this.onInterrupt = onInterrupt;
    this.onStale = onStale;
    this.onDisconnect = onDisconnect;
    this.session = null;
  }

  async start(model = "gemini-3.1-flash-live-preview", options) {
    if (this.session || typeof model !== "string" || !/^(models\/)?[A-Za-z0-9._-]+$/.test(model)) {
      throw new Error("Invalid Live session");
    }
    const transport = options === undefined ? this.createTransport() : new GeminiLiveTransport(model, options, this);
    return new Promise((resolve, reject) => {
      const session = { transport, reject, video: options?.video === true, offline: options === undefined && transport instanceof MockLiveTransport, ready: false, interrupted: false };
      this.session = session;
      const fail = (reason = "connection") => {
        if (this.session !== session) return;
        const safe = ["quota", "auth"].includes(reason) ? reason : "connection";
        if (options && !session.ready) reject(new Error(safe));
        this.stop();
        if (session.ready) this.onDisconnect(safe);
      };
      session.timeout = setTimeout(fail, options ? 11000 : 5000);
      try {
        transport.open(message => {
          if (this.session !== session) return;
          try {
            // Reconnection requires another explicit, authorized start.
            if (message.error || message.goAway) return fail();
            if (!session.ready) {
              if (!message.setupComplete) return fail();
              clearTimeout(session.timeout);
              session.ready = true;
              resolve();
              return;
            }
            const content = message.serverContent;
            // An interrupted generation ends at turnComplete. Keep sending mic
            // frames on this session while discarding the old response's tail.
            const interrupted = content?.interrupted && !session.interrupted;
            if (interrupted) {
              session.interrupted = true;
              this.onInterrupt();
            }
            let receivedAudio = false;
            const parts = content?.modelTurn?.parts || [];
            if (!Array.isArray(parts) || parts.length > 64) return fail();
            for (const part of parts) {
              if (this.session !== session) break;
              // Relay useLiveBridge.handleEvent (Apache-2.0), adapted for strict PCM,
              // no transcript storage and BoardBuddy's interruption boundary.
              const blob = part.inlineData || part.inline_data;
              const mime = blob?.mimeType || blob?.mime_type;
              if (typeof mime !== "string" || !/^audio\//i.test(mime)) continue;
              if (!/^audio\/pcm\s*;\s*rate\s*=\s*24000\s*$/i.test(mime)) {
                this.onUnsupportedAudio?.();
                continue;
              }
              // At most one second of mono PCM per encoded part.
              if (typeof blob.data !== "string" || blob.data.length > 64000) return fail();
              if (session.interrupted) {
                if (blob.data.length) this.onStale?.();
                continue;
              }
              const raw = atob(blob.data);
              if (raw.length % 2) return fail();
              if (raw.length) {
                receivedAudio = true;
                this.onAudio(Uint8Array.from(raw, c => c.charCodeAt(0)));
              }
            }
            // Relay useLiveBridge.handleEvent (Apache-2.0), adapted for partial
            // native transcripts. Never echo modelTurn text or interrupted tails.
            if (content && this.session === session && this.onTranscript &&
                (content.inputTranscription || content.interimInputTranscription ||
                 content.outputTranscription || interrupted || content.turnComplete)) {
              try {
                this.onTranscript({
                  input: content.inputTranscription,
                  interim: content.interimInputTranscription,
                  output: session.interrupted ? undefined : content.outputTranscription,
                  interrupted: Boolean(interrupted),
                  complete: Boolean(content.turnComplete),
                });
              } catch {
                // A display failure must not end voice playback.
                this.onTranscript = null;
              }
            }
            if (content?.turnComplete) session.interrupted = false;
            // The transport times only fresh events, never suppressed parts or duplicate signals.
            if (interrupted) return "interrupt";
            if (receivedAudio) return "audio";
          } catch {
            fail();
          }
        }, fail);
        if (!options && this.session === session) transport.send({
          setup: {
            model: model.startsWith("models/") ? model : "models/" + model,
            systemInstruction: { parts: [{
              text: "You are BoardBuddy, an electronics teacher. Explain concepts only. Never give assembly or wiring instructions. Defer to the student's explicitly accepted Studio plan. Never claim completion, hardware verification or electrical safety.",
            }] },
            generationConfig: { responseModalities: ["AUDIO"] },
          },
        });
      } catch {
        fail();
      }
    });
  }

  // Relay useLiveBridge.sendStageUpdate / main.py stage handling (Apache-2.0).
  // Only server-derived lesson changes enter the offline conversation.
  updateLesson(lesson) {
    const session = this.session;
    if (!session?.offline || !session.ready ||
        !["inventory", "wiring", "code", "test"].includes(lesson?.stage) ||
        typeof lesson.text !== "string" || !lesson.text.trim()) return false;
    if (lesson.text !== session.lesson) {
      session.transport.send({ realtimeInput: { text: lesson.text } });
      session.lesson = lesson.text;
    }
    return true;
  }

  allowFrames() {
    if (!this.session?.ready || (!this.session.offline && !this.session.video) || typeof this.onFrame !== "function" ||
        typeof OfflineFrames === "undefined") return false;
    this.#frames ??= new OfflineFrames();
    const session = this.session;
    // Relay useLiveBridge.sendFrame. The ordinary audio lab has no video grant.
    this.#frames.allow(session.transport, (jpeg, bytes) => {
      if (this.session !== session || !session.ready) return;
      if (session.video) {
        try {
          if (session.transport.sendVideo(bytes)) this.onFrame();
        } catch {
          this.stop();
          this.onDisconnect("connection");
        }
        return;
      }
      if (!session.offline) return;
      session.transport.send({ type: "image", data: jpeg, bytes, mimeType: "image/jpeg" });
      this.onFrame(jpeg);
    });
    return true;
  }

  offerFrame(source) {
    return this.#frames?.offer(source) ?? false;
  }

  revokeFrames() {
    this.#frames?.revoke();
  }

  sendAudio(bytes) {
    const session = this.session;
    // Drop rather than queue stale speech. Cap input at 100 ms per chunk.
    if (!session?.ready || !(bytes instanceof Uint8Array) || !bytes.length ||
        bytes.length % 2 || bytes.length > 3200 || session.transport.bufferedAmount >= 8192) return false;
    try {
      const audio = { mimeType: "audio/pcm;rate=16000", data: btoa(String.fromCharCode(...bytes)) };
      session.transport.send({ realtimeInput: { audio } });
      return true;
    } catch {
      this.stop();
      this.onDisconnect("connection");
      return false;
    }
  }

  stop() {
    const session = this.session;
    if (!session) return;
    this.revokeFrames();
    this.session = null;
    clearTimeout(session.timeout);
    if (!session.ready) session.reject(new Error("Live setup ended"));
    try { session.transport.close(); } catch { /* Already detached. */ }
  }
}
