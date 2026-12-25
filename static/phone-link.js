// Offline pairing uses Flask only for signaling and authenticated liveness.
(() => {
  const get = id => document.getElementById(id);
  const video = get("phone-video"), image = get("paired-image");
  const toggle = get("phone-toggle"), placeholder = get("paired-placeholder");
  const start = get("pair-start"), stop = get("pair-stop"), status = get("pair-status");
  const code = get(video ? "phone-code" : "pair-code");
  const duration = document.querySelector('meta[name="offline-minutes"]')?.content === "10" ? 600000 : 120000;
  let csrf = document.querySelector('meta[name="csrf-token"]').content;
  const remote = get("paired-video"), fallback = get("pair-jpeg");
  const timing = get("phone-timing");
  const qr = get("pair-qr"), manual = get("pair-manual"), note = get("phone-invite");
  const scanned = video && note.dataset?.pending === "1";
  let current = null, reservation = null, claiming = false;

  function hideInvitation() {
    if (video) return;
    qr.hidden = manual.hidden = true;
    qr.width = 0;
    manual.open = false;
    code.value = "";
  }

  function clearReservation(cancel) {
    if (!reservation) return;
    clearTimeout(reservation.timer);
    if (cancel) {
      leave(reservation.code);
      toggle.disabled = true;
    }
    reservation = null;
    code.value = "";
    note.hidden = true;
    manual.hidden = scanned;
    stop.disabled = true;
  }

  async function claim() {
    claiming = toggle.disabled = manual.hidden = true;
    status.textContent = "Checking Studio invitation…";
    try {
      const response = await fetch("/api/offline/redeem", {
        method: "POST", credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf }, body: "{}",
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      csrf = result.csrf;
      document.querySelector('input[name="csrf_token"]').value = csrf;
      if (!claiming || document.hidden) {
        status.textContent = "Disconnected · Scan a new QR";
        return leave(result.code);
      }
      // Confirm the rotated HttpOnly cookie made the round trip before
      // enabling capture. Continue the usual heartbeat throughout preview.
      await checkPresence();
      if (!claiming || document.hidden) return leave(result.code);
      code.value = result.code;
      note.textContent = "Studio " + result.code.slice(-4) + " · Check that this matches your laptop before sharing.";
      note.hidden = stop.disabled = false;
      stop.textContent = "Cancel invitation";
      status.textContent = "Waiting for your permission · Camera off";
      reservation = { code: result.code, timer: setTimeout(() => {
        clearReservation(true);
        if (current) end(current, "Invitation expired · Scan a new QR");
        else status.textContent = "Invitation expired · Scan a new QR";
      }, result.remaining) };
    } catch (error) {
      status.textContent = error instanceof SignalFailure ? error.message + " · Scan a new QR" :
        "Invitation expired, cancelled or already used · Scan a new QR";
    } finally {
      claiming = false;
      toggle.disabled = !reservation;
    }
  }

  // Local intervals only. Device clocks need not be synchronized.
  function measure(run, label, decodeMs) {
    const now = performance.now();
    const gap = run.lastFrame == null ? "" : " · gap " + Math.round(now - run.lastFrame) + " ms";
    run.lastFrame = now;
    timing.textContent = label + " " + ++run.count + gap +
      (decodeMs == null ? "" : " · decode " + Math.round(decodeMs) + " ms");
  }

  // Expose only a fixed operation and HTTP status, never SDP or invitation data.
  class SignalFailure extends Error {
    constructor(operation, status) {
      super("Phone link " + operation + " failed · HTTP " + status);
    }
  }

  async function checkPresence() {
    const response = await fetch("/api/offline/presence", {
      credentials: "same-origin", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new SignalFailure("presence", response.status);
    const state = await response.json();
    if (state.active !== true || (scanned && state.camera_only !== true)) throw Error();
  }

  async function signal(action, fields) {
    const response = await fetch("/api/offline/link", {
      method: "POST", credentials: "same-origin", redirect: "error", keepalive: action === "close",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ action, ...fields }), signal: AbortSignal.timeout(5000),
    });
    if (action === "poll" && response.status === 403) {
      const body = await response.json().catch(() => null);
      if (body?.error === "Pairing unavailable.") return { active: false, unavailable: true };
    }
    if (!response.ok) throw new SignalFailure(action, response.status);
    return response.json();
  }

  function leave(code) {
    signal("close", { code }).catch(() => {});
  }

  function release(stream) {
    stream?.getTracks().forEach(track => {
      track.onended = null;
      track.stop();
    });
  }

  function end(run, message = "Disconnected") {
    if (!run || current !== run) return;
    current = null;
    clearReservation(true);
    hideInvitation();
    clearTimeout(run.expiry);
    clearTimeout(run.invitationExpiry);
    clearTimeout(run.deadline);
    clearInterval(run.poll);
    clearInterval(run.send);
    clearInterval(run.monitor);
    if (run.callback != null) remote.cancelVideoFrameCallback?.(run.callback);
    if (run.track) {
      run.track.onended = null;
      run.track.stop();
      remote.onplaying = null;
      remote.srcObject = null;
      remote.hidden = true;
    }
    if (!video) fallback.disabled = false;
    run.pending = null;
    run.frames?.revoke();
    run.cancelGather?.();
    run.channel?.close();
    run.peer?.close();
    if (run.code) leave(run.code);
    start.disabled = !!video;
    if (video) {
      start.hidden = true;
      stop.hidden = true;
      toggle.hidden = false;
    }
    stop.disabled = true;
    placeholder.hidden = false;
    timing.textContent = "";
    status.textContent = message;
    code.value = "";
    if (video) {
      release(run.stream);
      video.srcObject = null;
      video.hidden = true;
      toggle.textContent = "Start rear camera";
      toggle.disabled = scanned;
      get("phone-state").textContent = "Camera off";
    } else {
      image.hidden = true;
      image.removeAttribute("src");
      if (run.url) URL.revokeObjectURL(run.url);
      if (run.loading) URL.revokeObjectURL(run.loading);
      window.dispatchEvent(new Event("boardbuddy-phone-ended"));
    }
  }

  function limitPreview(run) {
    clearTimeout(run.expiry);
    run.expiry = setTimeout(() => end(run, "Preview time limit reached · Pair again"), duration);
  }

  function begin() {
    const run = current = { count: 0 };
    // The phone bounds capture from the permission request. Studio has no
    // stream until the answer arrives. Its QR and connection timers guard setup.
    if (video) limitPreview(run);
    run.poll = setInterval(async () => {
      if (run !== current || run.checking) return;
      run.checking = true;
      let operation = run.code ? "heartbeat" : "presence";
      try {
        if (run.code) {
          const state = await signal("poll", { code: run.code });
          if (current !== run) return;
          if (state.unavailable) {
            run.code = null; // No room left to close.
            return end(run, "Pairing ended or expired · Connect again");
          }
          if (state.active !== true) throw Error();
          if (!video && state.reserved) {
            hideInvitation();
            status.textContent = "Studio " + run.code.slice(-4) + " · Waiting for phone camera and sharing permission";
          }
          if (!video && state.answer) {
            hideInvitation();
            clearTimeout(run.invitationExpiry);
            limitPreview(run);
            status.textContent = "Connecting to phone";
            deadline(run);
            operation = "WebRTC answer";
            await run.peer.setRemoteDescription({ type: "answer", sdp: state.answer });
          }
        } else if (video) {
          await checkPresence();
        }
      } catch (error) {
        const reason = error instanceof SignalFailure ? error.message :
          operation + (error.name === "TimeoutError" ? " timed out" : " failed");
        end(run, reason + " · Pair again");
      } finally {
        run.checking = false;
      }
    }, 2000);
    return run;
  }

  function deadline(run) {
    clearTimeout(run.deadline);
    run.deadline = setTimeout(() => end(run, "Phone link timed out · Pair again"), 15000);
  }

  if (video) {
    if (scanned) claim();
    toggle.addEventListener("click", async () => {
      if (current) return end(current, "Not sharing");
      if (document.hidden || claiming || (scanned && !reservation)) return;
      const run = begin();
      toggle.textContent = "Stop camera";
      get("phone-state").textContent = "Camera permission pending";
      status.textContent = "Not sharing";
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 },
            facingMode: { ideal: "environment" } }, audio: false,
        });
        if (current !== run) return release(stream);
        run.stream = stream;
        for (const track of stream.getVideoTracks()) track.onended = () => end(run, "Camera ended");
        video.srcObject = stream;
        video.hidden = false;
        await video.play();
        if (current !== run) return;
        placeholder.hidden = true;
        get("phone-state").textContent = "Camera on · Local preview";
        run.ready = true;
        start.hidden = false;
        start.disabled = false;
      } catch {
        end(run, run.stream ? "Camera opened but preview playback failed" :
          "Unable to open camera · Check camera permissions");
      }
    });
  } else {
    window.boardBuddyPhoneSource = () => current?.source ?? null;
  }

  // Let the browser render the video directly. Only the independent 1 Hz
  // multimodal selector draws pixels, and only after an additional opt-in.
  function showVideo(run, track) {
    if (current !== run || run.track || track.kind !== "video") {
      track.stop();
      return;
    }
    run.track = track;
    track.onended = () => end(run, "Phone disconnected");
    remote.muted = true;
    remote.srcObject = new MediaStream([track]);
    remote.hidden = false;
    let lastCount = 0, lastTime = performance.now(), captureDelay;
    function presented(now, info) {
      if (current !== run) return;
      run.count = info.presentedFrames ?? run.count + 1;
      if (Number.isFinite(info.captureTime)) {
        captureDelay = (info.expectedDisplayTime ?? now) - info.captureTime;
      }
      run.callback = remote.requestVideoFrameCallback(presented);
    }
    if (remote.requestVideoFrameCallback) run.callback = remote.requestVideoFrameCallback(presented);
    remote.onplaying = () => {
      if (current !== run || run.monitor) return;
      placeholder.hidden = true;
      stop.textContent = "Disconnect phone";
      status.textContent = "Phone connected · Live video";
      run.source = remote;
      deadline(run);
      run.monitor = setInterval(() => {
        if (current !== run) return;
        const now = performance.now();
        const count = remote.requestVideoFrameCallback ? run.count :
          remote.getVideoPlaybackQuality?.().totalVideoFrames;
        const progress = count ?? remote.currentTime;
        if (progress > lastCount && !track.muted && remote.readyState >= 2) {
          deadline(run);
          remote.dataset.frameId = String(progress);
          if (count != null && now > lastTime) {
            timing.textContent = Math.round((count - lastCount) * 1000 / (now - lastTime)) + " FPS" +
              (captureDelay >= 0 ? " · estimated delay " + Math.round(captureDelay) + " ms" : "");
          }
        }
        lastCount = progress;
        lastTime = now;
      }, 1000);
    };
    remote.play().catch(() => end(run, "Video unavailable · Reconnect using JPEG fallback"));
  }

  // Keep a decoded image available while its successor loads. Never queue decodes.
  async function receive(run, data) {
    if (current !== run) return;
    if (!(data instanceof ArrayBuffer) || !isLiveJpeg(new Uint8Array(data))) {
      return end(run, "Invalid phone frame");
    }
    if (run.loading) {
      run.pending = data;
      return;
    }
    const started = performance.now();
    const next = new Image();
    next.src = run.loading = URL.createObjectURL(new Blob([data], { type: "image/jpeg" }));
    try {
      await next.decode();
      if (current !== run) return;
      if (run.url) URL.revokeObjectURL(run.url);
      image.src = run.url = run.loading;
      run.loading = null;
      measure(run, "Received", performance.now() - started);
      next.dataset.frameId = String(run.count);
      run.source = next;
      image.hidden = false;
      placeholder.hidden = true;
      deadline(run);
      window.dispatchEvent(new Event("boardbuddy-phone-frame"));
      if (run.pending) {
        const latest = run.pending;
        run.pending = null;
        return receive(run, latest);
      }
    } catch {
      end(run, "Phone frame unavailable");
    }
  }

  function attach(run, channel) {
    if (current !== run || run.channel || channel.label !== "frames") return channel.close();
    run.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.onerror = channel.onclose = () => end(run, "Phone disconnected");
    channel.onmessage = ({ data }) => video ? end(run) : receive(run, data);
    channel.onopen = () => {
      if (current !== run) return;
      if (!video) {
        stop.textContent = "Disconnect phone";
        status.textContent = "Phone connected";
        deadline(run);
        return;
      }
      status.textContent = "Sharing with laptop";
      get("phone-state").textContent = "Camera on · Sharing";
      run.frames = new OfflineFrames();
      run.frames.allow(channel, jpeg => {
        if (current !== run || channel.readyState !== "open") return;
        try {
          if (jpeg.size > run.peer.sctp?.maxMessageSize) throw Error();
          channel.send(jpeg);
          measure(run, "Sent");
          deadline(run);
        } catch {
          end(run, "Unable to send phone frame");
        }
      });
      run.frames.offer(video);
      run.send = setInterval(() => run.frames.offer(video), 1000);
    };
  }

  // Non-trickle signaling. Send one complete description with host candidates.
  async function gather(run, description) {
    const peer = run.peer;
    await peer.setLocalDescription(description);
    if (current !== run) throw Error();
    if (peer.iceGatheringState !== "complete") {
      await new Promise((resolve, reject) => {
        run.cancelGather = reject;
        peer.onicegatheringstatechange = () => {
          if (peer.iceGatheringState === "complete") resolve();
        };
      });
    }
    if (current !== run) throw Error();
    return peer.localDescription.sdp;
  }

  start.addEventListener("click", async () => {
    if (document.hidden || start.disabled || (video ? !current?.ready : current)) return;
    const entered = reservation?.code ?? code.value.trim().toLowerCase();
    if (video && !/^[0-9a-f]{12}$/.test(entered)) {
      status.textContent = "Enter the 12-character code from Studio";
      return;
    }
    const run = video ? current : begin();
    start.disabled = true;
    stop.disabled = false;
    if (video) {
      toggle.hidden = true;
      start.hidden = true;
      stop.hidden = false;
      stop.textContent = "Stop sharing";
    }
    status.textContent = "Preparing direct connection";
    deadline(run);
    try {
      const peer = run.peer = new RTCPeerConnection({ iceServers: [] });
      peer.onconnectionstatechange = () => {
        if (current !== run) return;
        if (["failed", "disconnected", "closed"].includes(peer.connectionState)) {
          return end(run, "WebRTC " + peer.connectionState + " · Pair again");
        }
        if (video && run.native && peer.connectionState === "connected") {
          clearTimeout(run.deadline);
          status.textContent = "Connected · Sharing live video";
          get("phone-state").textContent = "Camera on · Sharing";
        }
      };
      if (video) {
        stop.textContent = "Stop sharing";
        const { offer } = await signal("join", { code: entered });
        if (current !== run) return leave(entered);
        clearReservation(false);
        stop.disabled = false;
        run.code = entered;
        code.value = "";
        run.native = /^m=video /m.test(offer);
        if (!run.native) peer.ondatachannel = event => attach(run, event.channel);
        await peer.setRemoteDescription({ type: "offer", sdp: offer });
        if (current !== run) return;
        if (run.native) {
          const track = run.stream.getVideoTracks()[0];
          if ("contentHint" in track) track.contentHint = "motion";
          peer.addTrack(track, run.stream);
        }
        const answer = await gather(run, await peer.createAnswer());
        if (current !== run) return;
        await signal("answer", { code: entered, answer });
      } else {
        fallback.disabled = true;
        if (!fallback.checked && peer.addTransceiver) {
          peer.addTransceiver("video", { direction: "recvonly" });
          peer.ontrack = event => showVideo(run, event.track);
        } else {
          attach(run, peer.createDataChannel("frames", { ordered: true, maxRetransmits: 0 }));
        }
        const offer = await gather(run, await peer.createOffer());
        if (current !== run) return;
        const result = await signal("create", { offer });
        if (current !== run) return leave(result.code);
        clearTimeout(run.deadline);
        code.value = run.code = result.code;
        manual.hidden = false;
        stop.textContent = "Cancel invitation";
        run.invitationExpiry = setTimeout(() => end(run, "Invitation expired · Connect again"), 120000);
        try {
          drawPhoneQR(qr, result.invite);
          status.textContent = "Studio " + run.code.slice(-4) + " · Waiting for phone · Scan within 2 minutes";
          qr.scrollIntoView?.({ block: "nearest" });
        } catch {
          qr.hidden = true;
          manual.open = true;
          status.textContent = "Waiting for phone · QR unavailable, use the manual code";
        }
      }
    } catch (error) {
      end(run, error instanceof SignalFailure ? error.message : reservation ? "Invitation expired or disconnected · Scan a new QR" :
        "Unable to pair · Check the code and trusted Wi-Fi");
    }
  });

  const disconnect = event => {
    claiming = false;
    if (reservation && !current) {
      clearReservation(true);
      status.textContent = "Disconnected · Invitation cancelled";
    }
    end(current, event?.type === "offline" ? "Network offline" :
      document.hidden ? "Camera stopped because this tab was hidden" : "Disconnected");
  };
  stop.addEventListener("click", disconnect);
  document.querySelector(".logout-form").addEventListener("submit", disconnect);
  for (const name of ["boardbuddy-media-stop", "boardbuddy-signout", "pagehide", "offline"]) {
    window.addEventListener(name, disconnect);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) disconnect(); });
})();
