// Browser transport for a single, server-constrained ephemeral grant.
// No media queue during setup or recovery. Never surface socket URLs or provider errors.
class GeminiLiveTransport {
  #token;
  #handle;
  #socket;
  #timeout;
  #retry;
  #resumed = false;
  #ready = false;
  #inputTime;
  #firstReceived = false;

  constructor(model, options, engine) {
    const { token, setup } = options || {};
    if (typeof token !== "string" || !/^auth_tokens\/[^\s]+$/.test(token) ||
        !model || setup?.model !== "models/" + model ||
        setup.generationConfig?.responseModalities?.join() !== "AUDIO") {
      throw new Error("auth");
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
    const url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta." +
      "GenerativeService.BidiGenerateContentConstrained?access_token=" + encodeURIComponent(this.#token);
    try {
      const socket = this.#socket = new WebSocket(url);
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
    this.receive(message);
    if (message.serverContent?.interrupted) {
      this.#inputTime = undefined;
      this.engine.onMetric?.("interruption", performance.now() - before);
    } else if (this.#inputTime !== undefined && message.serverContent?.modelTurn?.parts?.some(
      part => part.inlineData?.mimeType === "audio/pcm;rate=24000" && part.inlineData.data
    )) {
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
    this.engine.onInterrupt();
    this.engine.onStatus?.("reconnecting");
  }

  send(message) {
    if (!this.#ready || !message.realtimeInput?.audio) throw Error("connection");
    const audio = message.realtimeInput.audio;
    this.#socket.send(JSON.stringify({ realtimeInput: { audio } }));
    if (!this.#firstReceived) this.#inputTime ??= performance.now();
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
    this.#token = this.#handle = null;
    this.#detach();
  }
}
