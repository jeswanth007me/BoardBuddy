// Only fresh canvas pixels enter the offline frame path. Strip application and
// comment segments (including EXIF, thumbnails, ICC and XMP) before delivery.
function liveJpegParts(bytes, strip) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 128 * 1024 ||
      bytes[0] !== 255 || bytes[1] !== 216) return null;
  const parts = [];
  let start = 0, pos = 2, sized = false, scan = false;
  while (pos < bytes.length) {
    if (bytes[pos] !== 255) {
      if (!scan) return null;
      pos++;
      continue;
    }
    const marker = pos++;
    while (bytes[pos] === 255) pos++;
    const code = bytes[pos++];
    if (scan && (code === 0 || (code >= 208 && code <= 215))) continue;
    if (code === 217) {
      if (!scan || pos !== bytes.length) return null;
      parts.push(bytes.subarray(start));
      return parts;
    }
    const length = bytes[pos] * 256 + bytes[pos + 1];
    if (!Number.isInteger(length) || length < 2 || pos + length > bytes.length) return null;
    if ((code >= 224 && code <= 239) || code === 254) {
      if (!strip) return null;
      parts.push(bytes.subarray(start, marker));
      start = pos + length;
    } else if (code === 192 || code === 194) {
      const height = bytes[pos + 3] * 256 + bytes[pos + 4];
      const width = bytes[pos + 5] * 256 + bytes[pos + 6];
      if (sized || length < 11 || !height || !width || Math.max(width, height) > 480) return null;
      sized = true;
    } else if (code === 218) {
      if (!sized || length < 8) return null;
      scan = true;
    } else if (![196, 219, 221].includes(code)) return null;
    pos += length;
  }
  return null;
}

function isLiveJpeg(bytes) {
  return Boolean(liveJpegParts(bytes, false));
}

async function encodeLiveFrame(source) {
  const width = source.videoWidth ?? source.naturalWidth ?? source.width;
  const height = source.videoHeight ?? source.naturalHeight ?? source.height;
  if (!width || !height) throw Error("Frame unavailable");
  // Relay useLiveBridge.grabFrame (Apache-2.0), adapted for bounded JPEGs,
  // portrait inputs and a private per-encoding canvas instead of base64.
  if (source.readyState != null && source.readyState < 2) throw Error("Frame unavailable");
  const scale = Math.min(1, 480 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Frame unavailable");
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.65));
    if (blob?.type !== "image/jpeg" || blob.size > 128 * 1024) throw Error("Encoding failed");
    const parts = liveJpegParts(new Uint8Array(await blob.arrayBuffer()), true);
    if (!parts) throw Error("Invalid frame");
    return new Blob(parts, { type: "image/jpeg" });
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// One in-flight encoding and one replaceable source reference, never a FIFO.
// Consent identity invalidates callbacks even after a rapid revoke/re-enable.
class OfflineFrames {
  #consent;
  #pending;
  #timer;
  #busy = false;
  #next = 0;
  // Relay resilience.py CircuitBreaker, adapted to the single encoder.
  // After three failures, wait for a new offer after cooldown. Never replay.
  #failures = 0;
  #openedAt = null;

  allow(transport, deliver) {
    this.#consent ??= { transport, deliver };
  }

  revoke() {
    clearTimeout(this.#timer);
    this.#pending = this.#timer = this.#consent = null;
    this.#failures = 0;
    this.#openedAt = null;
  }

  offer(source) {
    if (!source || !this.#consent) return false;
    if (this.#openedAt !== null && performance.now() - this.#openedAt < 5000) return false;
    this.#pending = source;
    this.#schedule();
    return true;
  }

  #schedule() {
    if (!this.#pending || this.#busy || this.#timer != null) return;
    // Yield to audio and control work, including on the first offer.
    this.#timer = setTimeout(() => this.#flush(), Math.max(0, Math.ceil(this.#next - performance.now())));
  }

  async #flush() {
    this.#timer = null;
    const consent = this.#consent;
    if (!consent || !this.#pending || this.#busy) return;
    if (performance.now() < this.#next) return this.#schedule();
    const source = this.#pending;
    this.#pending = null;
    if (consent.transport.bufferedAmount !== 0) return;
    this.#busy = true;
    this.#next = performance.now() + 1000;
    try {
      const jpeg = await encodeLiveFrame(source);
      const bytes = new Uint8Array(await jpeg.arrayBuffer());
      if (this.#consent === consent && consent.transport.bufferedAmount === 0) {
        this.#next = performance.now() + 1000;
        consent.deliver(jpeg, bytes);
        this.#failures = 0;
        this.#openedAt = null;
      }
    } catch {
      if (this.#consent === consent && ++this.#failures >= 3) {
        this.#openedAt = performance.now();
        this.#pending = null;
      }
    } finally {
      this.#busy = false;
      this.#schedule();
    }
  }
}
