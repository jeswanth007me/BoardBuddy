// Browser transport for a single, server-constrained ephemeral grant.
// No media queue during setup or recovery. Never surface socket URLs or provider errors.
class GeminiLiveTransport {
  #local;
  #videoAllowed;
  #nextVideo = 0;
  #token;
  #handle;
  #socket;
  #timeout;
  #retry;
  #resumed = false;
  #ready = false;
  #inputTime;
  #firstReceived = false;

  constructor(model, options, engine, local = null) {
    // Local rehearsal has no credential and never constructs a provider URL.
    if (local instanceof StudioLoopback && !options.token) {
      this.#local = local;
      this.setup = options.setup;
      this.engine = engine;
      return;
    }
    const { token, setup } = options || {};
    if (typeof token !== "string" || !/^auth_tokens\/[^\s]+$/.test(token) ||
        !model || setup?.model !== "models/" + model ||
        setup.generationConfig?.responseModalities?.join() !== "AUDIO") {
      throw new Error("auth");
    }
    if (options.video === true) {
      if (model !== "gemini-4-live" || setup.sessionResumption ||
          typeof options.videoAllowed !== "function") throw Error("auth");
      this.#videoAllowed = options.videoAllowed;
    }
    this.#token = token;
    this.setup = setup;
    this.engine = engine;
  }

  get bufferedAmount() {
    return this.#ready ? this.#socket.bufferedAmount : Infinity;
  }

  open(receive, disconnect) {
    this.receive = receive;
    this.disconnect = disconnect;
    this.#connect();
  }

  #connect() {
    const started = performance.now();
    const url = this.#local ? null : "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta." +
      "GenerativeService.BidiGenerateContentConstrained?access_token=" + encodeURIComponent(this.#token);
    try {
      const socket = this.#socket = this.#local ?? new WebSocket(url);
      socket.binaryType = "arraybuffer";
      this.#timeout = setTimeout(() => this.disconnect("connection"), 10000);
      socket.onopen = () => {
        if (socket !== this.#socket) return;
        const setup = { ...this.setup };
        if (this.#handle) setup.sessionResumption = { handle: this.#handle };
        this.#handle = null;
        try { socket.send(JSON.stringify({ setup })); }
        catch { this.disconnect("connection"); }
      };
      if (this.#local) queueMicrotask(() => socket.onopen?.());
      socket.onmessage = event => {
        if (socket !== this.#socket) return;
        try {
          const raw = event.data;
          if ((typeof raw === "string" ? raw.length : raw.byteLength) > 262144) throw Error();
          this.#message(JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)), started);
        } catch { this.disconnect("connection"); }
      };
      // Errors also generate close events, which carry quota and policy information.
      socket.onclose = event => {
        if (socket !== this.#socket) return;
        this.#failure(event.code, event.reason);
      };
    } catch { this.disconnect("connection"); }
  }

  #failure(code, reason) {
    if (code === 429 || /quota|resource.exhausted|rate.limit|429/i.test(reason)) return this.disconnect("quota");
    if ([1008, 401, 403].includes(code) || /permission.denied|unauthenticated/i.test(reason)) return this.disconnect("auth");
    if (code === 1006) return this.#resume();
    this.disconnect("connection");
  }

  #message(message, started) {
    if (message.error) {
      const { code, status, message: text } = message.error;
      return this.#failure(code, status + " " + text);
    }
    if (!this.#ready) {
      if (!message.setupComplete) return this.disconnect("connection");
      clearTimeout(this.#timeout);
      this.#ready = true;
      if (!this.#resumed) this.receive(message);
      this.engine.onMetric?.("setup", performance.now() - started);
      this.engine.onStatus?.("connected");
      return;
    }
    const update = message.sessionResumptionUpdate;
    if (update) {
      this.#handle = update.resumable === true && typeof update.newHandle === "string" &&
        update.newHandle.length <= 8192 ? update.newHandle : null;
    }
    if (message.goAway) return this.#resume();
    const before = performance.now();
    const event = this.receive(message);
    if (event === "interrupt") {
      this.#inputTime = undefined;
      this.engine.onMetric?.("interruption", performance.now() - before);
    } else if (this.#inputTime !== undefined && event === "audio") {
      this.#firstReceived = true;
      this.engine.onMetric?.("firstAudio", before - this.#inputTime);
      this.#inputTime = undefined;
    }
  }

  #resume() {
    if (!this.#ready || this.#resumed || !this.#handle || !this.setup.sessionResumption) {
      return this.disconnect("connection");
    }
    this.#resumed = true;
    this.#detach();
    this.#retry = setTimeout(() => this.#connect(), 750);
    this.engine.onInterrupt("recovery");
    this.engine.onStatus?.("reconnecting");
  }

  send(message) {
    if (this.#ready && this.#local) {
      this.#local.send(JSON.stringify(message));
      return;
    }
    if (!this.#ready || !message.realtimeInput?.audio) throw Error("connection");
    const audio = message.realtimeInput.audio;
    this.#socket.send(JSON.stringify({ realtimeInput: { audio } }));
    if (!this.#firstReceived) this.#inputTime ??= performance.now();
  }

  sendVideo(bytes) {
    if (!this.#ready || !this.#videoAllowed || this.bufferedAmount !== 0 ||
        performance.now() < this.#nextVideo || !isLiveJpeg(bytes)) return false;
    const video = jpegInput(bytes);
    if (!this.#videoAllowed() || !this.#ready) return false;
    this.#socket.send(JSON.stringify({ realtimeInput: { video } }));
    this.#nextVideo = performance.now() + 1000;
    return true;
  }

  #detach() {
    clearTimeout(this.#timeout);
    clearTimeout(this.#retry);
    this.#ready = false;
    this.#inputTime = undefined;
    this.#firstReceived = false;
    const socket = this.#socket;
    this.#socket = null;
    if (socket) {
      socket.onmessage = socket.onopen = socket.onclose = null;
      socket.close();
    }
  }

  close() {
    this.#videoAllowed = null;
    this.#token = this.#handle = null;
    this.#detach();
  }
}

// In-memory peer for Studio only. Exercise setup and serialization without
// storing samples, synthesizing replies or granting a network transport.
class StudioLoopback {
  bufferedAmount = 0;
  send(json) {
    const { setup, realtimeInput } = JSON.parse(json);
    if (setup) {
      this.onmessage({ data: '{"setupComplete":{}}' });
      return;
    }
    if (!realtimeInput?.audio && !realtimeInput?.video && !realtimeInput?.text) throw Error("input");
  }
  close() {}
}

// Imported by the offline Studio as a module. The audio lab loads this script
// before LiveEngine and cannot select this adapter through a provider grant.
if (typeof document !== "undefined" && !document.currentScript) {
  LiveEngine.studioTransport = (engine, instruction) => new class extends MockLiveTransport {
    open(receive, disconnect) {
      this.receive = receive;
      this.disconnect = disconnect;
    }
    send(event) {
      if (event.setup) {
        const setup = { ...event.setup, systemInstruction: { parts: [{ text: instruction }] },
          realtimeInputConfig: { automaticActivityDetection: { disabled: false },
            activityHandling: "START_OF_ACTIVITY_INTERRUPTS" } };
        this.bridge = new GeminiLiveTransport(null, { setup }, engine, new StudioLoopback());
        this.bridge.open(this.receive, this.disconnect);
        return;
      }
      // Relay main.py upstream image dispatch, adapted to validated JPEG bytes
      // and Gemini JSON. Only the in-memory peer accepts these envelopes.
      if (event.type === "image") {
        if (event.mimeType !== "image/jpeg" || !isLiveJpeg(event.bytes)) return;
        this.bridge.send({ realtimeInput: { video: jpegInput(event.bytes) } });
      } else {
        this.bridge.send(event);
      }
    }
    close() { this.bridge?.close(); super.close(); }
  }();
}


// Relay image dispatch shared by the local peer and separately approved lab.
function jpegInput(bytes) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return { mimeType: "image/jpeg", data: btoa(raw) };
}
