const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const read = name => fs.readFileSync(require.resolve("../" + name), "utf8");
const qrSource = read("static/phone-qr.js");
const source = qrSource + "\n" + read("static/phone-link.js");
const invitation = "a".repeat(32);
const code = "a12b34c56def";

test("both offline pages load the frame helper before the phone client", () => {
  for (const name of ["monitor", "offline_phone"]) {
    const html = read("templates/" + name + ".html");
    assert.match(html, /src="\/static\/live-frames\.js" defer[\s\S]+src="\/static\/phone-link\.js" defer/);
  }
});

function devices(decode = async () => {}, minutes = "2", scan = false, native = false) {
  let offer, answer, host, guest, sender, receiver, deliver;
  const requests = [], sent = [], events = [], revoked = [], decoded = [];
  const track = { kind: "video", stop() { this.ended = true; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  function page(phone) {
    const elements = {}, timers = new Set();
    const element = () => ({
      value: "", addEventListener(name, fn) { this[name] = fn; }, play: async () => {},
      removeAttribute(name) { delete this[name]; },
    });
    const get = id => elements[id] ||= element();
    const window = { ...element(), dispatchEvent(event) { events.push(event.type); } };
    const document = {
      ...element(), querySelector: get,
      getElementById(id) { return !phone && id === "phone-video" ? null : get(id); },
    };
    get('meta[name="csrf-token"]').content = "fixture";
    get('meta[name="offline-minutes"]').content = minutes;
    get("pair-qr").getContext = () => ({ fillRect() {} });
    if (phone && scan) get("phone-invite").dataset = { pending: "1" };
    get("pair-jpeg").checked = !native;
    get("paired-video").dataset = {};
    get("paired-video").readyState = 4;
    const mediaDevices = { async getUserMedia(opts) {
      assert.equal(opts.video.facingMode.ideal, "environment");
      assert.equal(opts.audio, false);
      return stream;
    } };
    const timer = (fn, ms) => {
      const handle = { fn, ms };
      timers.add(handle);
      return handle;
    };
    const clear = handle => timers.delete(handle);
    let serial = 0;
    vm.runInNewContext(source, {
      location: { origin: "https://preview.example", protocol: "https:" },
      MediaStream: class { constructor(tracks) { this.tracks = tracks; } },
      window, document, performance, navigator: { mediaDevices }, Blob, ArrayBuffer, AbortSignal, Event,
      setInterval: timer, setTimeout: timer, clearInterval: clear, clearTimeout: clear,
      URL: { createObjectURL: blob => { decoded.push(blob); return "blob:" + ++serial; }, revokeObjectURL: url => revoked.push(url) },
      Image: class { dataset = {}; decode = decode; },
      isLiveJpeg: bytes => bytes[0] === 255,
      OfflineFrames: class {
        allow(channel, fn) { deliver = fn; }
        offer(video) { assert.equal(video, get("phone-video")); }
        revoke() { deliver = null; }
      },
      RTCPeerConnection: class {
        constructor(options) {
          assert.equal(options.iceServers.length, 0);
          this.iceGatheringState = "complete";
          if (phone) guest = this;
          else host = this;
        }
        createDataChannel(label) {
          return receiver = { label, close() { this.closed = true; } };
        }
        addTransceiver(kind, opts) {
          assert.equal(kind, "video");
          assert.equal(opts.direction, "recvonly");
          this.native = true;
        }
        addTrack(t, s) {
          assert.equal(t, track);
          assert.equal(s, stream);
          this.track = t;
        }
        async createOffer() { return { sdp: this.native ? "m=video 9" : "studio" }; }
        async createAnswer() { return { sdp: "phone" }; }
        async setLocalDescription(desc) { this.localDescription = desc; }
        async setRemoteDescription(desc) {
          assert.equal(desc.sdp, phone ? (native ? "m=video 9" : "studio") : "phone");
          if (phone) return;
          if (native) {
            assert.equal(guest.track, track);
            this.ontrack({ track: { kind: "video", stop() { this.stopped = true; } } });
            get("paired-video").onplaying();
            guest.connectionState = "connected";
            guest.onconnectionstatechange();
            return;
          }
          sender = { label: receiver.label, readyState: "open", send: blob => sent.push(blob),
            close() { this.closed = true; } };
          guest.ondatachannel({ channel: sender });
          receiver.onopen();
          sender.onopen();
        }
        close() { this.closed = true; }
      },
      async fetch(path, options) {
        assert.equal(options.credentials, "same-origin");
        if (path === "/api/offline/presence") {
          window.presenceChecks = (window.presenceChecks || 0) + 1;
          return Response.json({ active: true, camera_only: scan && !window.wrongRole },
            { status: window.presenceStatus || 200 });
        }
        if (path === "/api/offline/redeem") {
          assert.equal(options.headers["X-CSRF-Token"], "fixture");
          requests.push({ action: "redeem" });
          return Response.json({ code, remaining: 99000, csrf: "rotated" });
        }
        assert.equal(path, "/api/offline/link");
        assert.equal(options.headers["X-CSRF-Token"], phone && scan ? "rotated" : "fixture");
        const body = JSON.parse(options.body);
        requests.push(body);
        if (body.action === "create") {
          offer = body.offer;
          return Response.json({ code, invite: invitation });
        }
        if (body.action === "claim") return Response.json({ code, remaining: 99000 });
        assert.equal(body.code, code);
        if (body.action === "poll" && window.pollStatus) {
          return Response.json({ error: "Pairing unavailable." }, { status: window.pollStatus });
        }
        if (body.action === "join") return Response.json({ offer });
        if (body.action === "answer") answer = body.answer;
        return Response.json({ active: true, answer: !phone && body.action === "poll" ? answer : undefined });
      },
    });
    return { window, document, mediaDevices, get, timers, tick: ms => [...timers].find(t => t.ms === ms).fn() };
  }
  const phone = page(true), studio = page(false);
  return { phone, studio, requests, sent, events, revoked, decoded, stream, track,
    get host() { return host; }, get receiver() { return receiver; }, get sender() { return sender; },
    send: blob => deliver(blob),
    async pair() {
      await studio.get("pair-start").click();
      await phone.get("phone-toggle").click();
      phone.get("phone-code").value = studio.get("pair-code").value;
      await phone.get("pair-start").click();
      await studio.tick(2000);
    },
  };
}

test("preview alone sends no offer or image and invalid code cannot authorize sharing", async () => {
  const d = devices();
  await d.phone.get("phone-toggle").click();
  await d.phone.tick(2000);
  d.phone.get("phone-code").value = "invalid";
  await d.phone.get("pair-start").click();
  assert.deepEqual(d.requests, []);
  assert.equal(d.phone.get("phone-video").srcObject, d.stream);
  d.phone.get("phone-toggle").click();
  assert.ok(d.track.ended);
});

test("pair and deliver direct frames, replace source, revoke Studio and release phone", async () => {
  const d = devices();
  await d.pair();
  assert.equal(d.phone.get("phone-toggle").hidden, true);
  assert.equal(d.phone.get("pair-start").hidden, true);
  assert.equal(d.phone.get("pair-stop").hidden, false);
  assert.deepEqual(d.requests, [
    { action: "create", offer: "studio" }, { action: "join", code },
    { action: "answer", answer: "phone", code }, { action: "poll", code },
  ]);
  const getSource = d.studio.window.boardBuddyPhoneSource;
  assert.equal(getSource(), null);
  const fixture = new Blob([Uint8Array.of(255, 216)]);
  for (const id of ["1", "2"]) {
    d.send(fixture);
    await d.receiver.onmessage({ data: await d.sent.shift().arrayBuffer() });
    assert.equal(getSource().dataset.frameId, id);
    assert.equal(getSource().src, d.studio.get("paired-image").src);
  }
  assert.equal(d.requests.length, 4);
  d.studio.window["boardbuddy-media-stop"]();
  assert.equal(getSource(), null);
  assert.ok(d.host.closed && d.receiver.closed);
  assert.deepEqual(d.revoked, ["blob:1", "blob:2"]);
  assert.deepEqual(d.events, ["boardbuddy-phone-frame", "boardbuddy-phone-frame", "boardbuddy-phone-ended"]);
  d.sender.onclose();
  assert.ok(d.track.ended);
  assert.equal(d.phone.get("phone-toggle").hidden, false);
  assert.equal(d.phone.get("pair-stop").hidden, true);
  assert.equal(d.phone.timers.size + d.studio.timers.size, 0);
});

test("invalid frame ends the link and sharing expiry releases camera", async () => {
  const d = devices();
  await d.pair();
  await d.receiver.onmessage({ data: "not a JPEG" });
  assert.ok(d.host.closed);
  d.phone.tick(120000);
  assert.ok(d.track.ended && d.sender.closed);
});

test("camera refusal and permission granted after page exit fail closed", async () => {
  const d = devices();
  d.phone.mediaDevices.getUserMedia = async () => { throw Error(); };
  await d.phone.get("phone-toggle").click();
  assert.ok(d.phone.get("pair-start").disabled);
  let grant;
  d.phone.mediaDevices.getUserMedia = () => new Promise(resolve => { grant = resolve; });
  const pending = d.phone.get("phone-toggle").click();
  d.phone.window.pagehide();
  grant(d.stream);
  await pending;
  assert.ok(d.track.ended);
  assert.equal(d.phone.get("phone-video").srcObject, null);
  assert.deepEqual(d.requests, []);
});

test("a slow Studio decode retains only the latest waiting JPEG", async () => {
  let resume;
  const d = devices(() => resume ? Promise.resolve() : new Promise(resolve => { resume = resolve; }));
  await d.pair();
  const offer = id => d.receiver.onmessage({ data: Uint8Array.of(255, id).buffer });
  const first = offer(1);
  await offer(2);
  await offer(3);
  assert.equal(d.decoded.length, 1);
  resume();
  await first;
  assert.equal(d.decoded.length, 2);
  assert.equal(new Uint8Array(await d.decoded[1].arrayBuffer())[1], 3);
  assert.equal(d.studio.window.boardBuddyPhoneSource().dataset.frameId, "2");
});

test("disconnect during decode clears the pending frame and prevents stale publication", async () => {
  let resume;
  const d = devices(() => new Promise(resolve => { resume = resolve; }));
  await d.pair();
  const data = Uint8Array.of(255, 1).buffer;
  const first = d.receiver.onmessage({ data });
  await d.receiver.onmessage({ data });
  d.receiver.onclose();
  resume();
  await first;
  assert.equal(d.decoded.length, 1);
  assert.equal(d.studio.window.boardBuddyPhoneSource(), null);
  assert.deepEqual(d.revoked, ["blob:1"]);
});

test("extended preview expires on both devices and clears local timing counters", async () => {
  const d = devices(undefined, "10");
  await d.pair();
  for (let i = 0; i < 2; i++) {
    d.send(new Blob([Uint8Array.of(255, i)]));
    await d.receiver.onmessage({ data: await d.sent.shift().arrayBuffer() });
  }
  assert.match(d.phone.get("phone-timing").textContent, /Sent 2 · gap/);
  assert.match(d.studio.get("phone-timing").textContent, /Received 2 · gap .*decode/);
  d.studio.tick(600000);
  d.phone.tick(600000);
  assert.ok(d.host.closed && d.track.ended);
  assert.equal(d.studio.get("phone-timing").textContent, "");
});

test("QR encodes only the HTTPS camera link and invitation with a four-module border", () => {
  const location = { protocol: "https:", origin: "https://preview.example" };
  const ctx = { location };
  vm.runInNewContext(qrSource, ctx);
  const grid = ctx.phoneMatrix(location.origin + "/camera?invite=" + invitation);
  // Independent version 6-L mask 0 reference matrix from the installed npm QR utility.
  assert.equal(require("node:crypto").createHash("sha256").update(JSON.stringify(grid)).digest("hex"),
    "6a4b9d7aa866b1f1edae4fb1aa759ef3a62e5e9845d73fa89b4bfc72f5ec9424");
  const expected = [];
  grid.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) expected.push([(x+4)*6, (y+4)*6, 6, 6]);
  }));
  const pixels = [];
  const canvas = { getContext: () => ({ fillRect(...args) { pixels.push(args); } }) };
  ctx.drawPhoneQR(canvas, invitation);
  assert.deepEqual(pixels.slice(1), expected);
  assert.equal(canvas.width, 294);
  assert.throws(() => ctx.drawPhoneQR(canvas, code));
  location.protocol = "http:";
  assert.throws(() => ctx.drawPhoneQR(canvas, invitation));
});

test("Studio presents QR first and clears QR and manual fallback on expiry or cancel", async () => {
  for (const expire of [true, false]) {
    const { studio } = devices(undefined, "10");
    await studio.get("pair-start").click();
    assert.equal(studio.get("pair-qr").hidden, false);
    assert.ok(!studio.get("pair-manual").open);
    if (expire) studio.tick(120000);
    else studio.get("pair-stop").click();
    assert.equal(studio.get("pair-qr").width, 0);
    assert.equal(studio.get("pair-code").value, "");
    assert.match(studio.get("pair-status").textContent, expire ? /expired/ : /Disconnected/);
  }
});

test("scanning reserves only, preview and sharing require separate user actions", async () => {
  const d = devices(undefined, "10", true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(d.requests, [{ action: "redeem" }]);
  assert.equal(d.phone.get("phone-code").value, code);
  assert.ok(!d.phone.get("phone-video").srcObject);
  await d.studio.get("pair-start").click();
  await d.phone.get("phone-toggle").click();
  assert.ok(d.phone.get("phone-video").srcObject);
  assert.equal(d.requests.some(r => r.action === "join"), false);
  await d.phone.get("pair-start").click();
  await d.studio.tick(2000);
  assert.ok(d.sender && d.receiver);
  assert.equal(d.studio.get("pair-qr").hidden, true);
  assert.equal(d.studio.get("pair-status").textContent, "Phone connected");
});

test("cancel before camera permission relinquishes a scanned invitation", async () => {
  const d = devices(undefined, "10", true);
  await new Promise(resolve => setImmediate(resolve));
  d.phone.get("pair-stop").click();
  assert.deepEqual(d.requests.at(-1), { action: "close", code });
  assert.equal(d.phone.get("phone-code").value, "");
  assert.equal(d.phone.timers.size, 0);
});

test("native phone video renders without a JPEG channel and tears down on Stop", async () => {
  const d = devices(undefined, "10", true, true);
  await new Promise(resolve => setImmediate(resolve));
  await d.studio.get("pair-start").click();
  assert.equal(d.receiver, undefined);
  await d.phone.get("phone-toggle").click();
  assert.ok(!d.requests.some(r => r.action === "join"));
  await d.phone.get("pair-start").click();
  await d.studio.tick(2000);
  const player = d.studio.get("paired-video");
  const remote = player.srcObject.tracks[0];
  assert.equal(d.studio.window.boardBuddyPhoneSource(), player);
  assert.equal(player.muted, true);
  assert.equal(d.sent.length, 0);
  assert.equal(d.decoded.length, 0);
  player.currentTime = 1;
  d.studio.tick(1000);
  assert.equal(player.dataset.frameId, "1");
  d.studio.get("pair-stop").click();
  assert.equal(player.srcObject, null);
  assert.ok(remote.stopped && d.host.closed);
  assert.equal(d.studio.window.boardBuddyPhoneSource(), null);
  d.phone.get("pair-stop").click();
  assert.ok(d.track.ended);
});

test("two-minute native link drops the QR deadline after a successful late join", async () => {
  const d = devices(undefined, "2", true, true);
  await new Promise(resolve => setImmediate(resolve));
  await d.studio.get("pair-start").click();
  const invitationTimers = [...d.studio.timers].filter(t => t.ms === 120000);
  await d.phone.get("phone-toggle").click();
  await d.phone.tick(2000);
  await d.phone.get("pair-start").click();
  await d.studio.tick(2000);
  assert.ok(d.studio.window.boardBuddyPhoneSource());
  assert.ok(invitationTimers.every(timer => !d.studio.timers.has(timer)));
  assert.equal([...d.studio.timers].filter(t => t.ms === 120000).length, 1);
  assert.ok(!d.track.ended);
  d.phone.tick(120000);
  assert.ok(d.track.ended);
});

test("phone distinguishes heartbeat denial, device termination and WebRTC loss", async () => {
  const d = devices(undefined, "2", true, true);
  await new Promise(resolve => setImmediate(resolve));
  await d.phone.get("phone-toggle").click();
  d.phone.window.presenceStatus = 403;
  await d.phone.tick(2000);
  assert.match(d.phone.get("pair-status").textContent, /presence failed · HTTP 403/);
  assert.ok(d.track.ended);
  const local = devices();
  await local.phone.get("phone-toggle").click();
  local.track.onended();
  assert.equal(local.phone.get("pair-status").textContent, "Camera ended");
  assert.ok(local.track.ended);
  const remote = devices(undefined, "2", false, true);
  await remote.pair();
  remote.host.connectionState = "disconnected";
  remote.host.onconnectionstatechange();
  assert.match(remote.studio.get("pair-status").textContent, /WebRTC disconnected/);
  assert.ok(remote.host.closed);
});

test("scanned camera requires the rotated camera role before permission", async () => {
  for (const failure of [{ presenceStatus: 401 }, { wrongRole: true }]) {
    const d = devices(undefined, "2", true, true);
    Object.assign(d.phone.window, failure);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(d.phone.window.presenceChecks, 1);
    assert.ok(d.phone.get("phone-toggle").disabled);
    await d.phone.get("phone-toggle").click();
    assert.ok(!d.phone.get("phone-video").srcObject);
    if (failure.presenceStatus) assert.match(d.phone.get("pair-status").textContent, /HTTP 401/);
  }
});

test("deleted room ends polling without duplicate close and authentication errors stay visible", async () => {
  for (const status of [403, 401]) {
    const d = devices(undefined, "2", false, true);
    await d.pair();
    d.studio.window.pollStatus = status;
    await d.studio.tick(2000);
    assert.ok(d.host.closed);
    assert.equal(d.studio.timers.size, 0);
    if (status === 403) {
      assert.equal(d.requests.filter(r => r.action === "close").length, 0);
      assert.match(d.studio.get("pair-status").textContent, /Pairing ended or expired/);
    } else {
      assert.match(d.studio.get("pair-status").textContent, /HTTP 401/);
    }
  }
});
