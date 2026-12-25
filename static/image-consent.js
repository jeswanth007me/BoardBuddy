// The server selects the image workflow independently of chat authorization.
const imageWorkflow = (() => {
  const cloud = document.body.dataset.imageProvider === "gemini";
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  let reviewing = false;

  async function confirmSelection(blob, send) {
    const dialog = document.querySelector("#image-consent");
    const preview = dialog.querySelector("img");
    const approve = dialog.querySelector('[value="approve"]');
    const disclosure = document.querySelector("#teacher-disclosure");
    if (send && !disclosure) throw new Error("Gemini image analysis is disabled.");
    if (disclosure) {
      disclosure.hidden = !send;
      document.querySelector("#preview-disclosure").hidden = send;
      approve.textContent = send ? "Send this image to Google Gemini" : "Authorize this image and test consent";
    }
    const url = URL.createObjectURL(blob);
    try {
      dialog.returnValue = "";
      approve.disabled = true;
      preview.src = url;
      await preview.decode();
      approve.disabled = false;
      dialog.showModal();
      await new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
      return dialog.returnValue === "approve";
    } finally {
      preview.removeAttribute("src");
      URL.revokeObjectURL(url);
    }
  }

  async function authorize(file, form, send) {
    if (!window.crypto?.subtle) throw new Error("Use HTTPS to review this image securely.");
    // Snapshot once, including for disk-backed files. Never recapture after approval.
    const bytes = await file.arrayBuffer();
    const frozen = new Blob([bytes], { type: file.type });
    if (!await confirmSelection(frozen, send)) return false;
    const hash = await window.crypto.subtle.digest("SHA-256", bytes);
    const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    const response = await fetch("/api/cloud/image-consent", {
      method: "POST", redirect: "error",
      headers: { "X-CSRF-Token": csrf, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "gemini", mode: "manual", image_sha256: digest, consent: true,
        ...(send ? { send_teacher_image: true } : {}) }),
    });
    const data = await response.json();
    if (!response.ok || !data.consent_token) throw new Error(data.error || "Consent could not be recorded.");
    if (send) form.append("send_teacher_image", "1");
    form.append("provider", "gemini");
    form.append("mode", "manual");
    form.append("consent_token", data.consent_token);
    form.append("image", frozen, "selection");
    return true;
  }

  async function submit(file, check = null, send = false) {
    const form = new FormData();
    if (check !== null) {
      if (cloud) throw new Error("Part checks require the local provider.");
      if (check.identify) form.append("identify_part", "1");
      else form.append("kit_project", check.project);
    }
    if (cloud) {
      if (reviewing) throw new Error("An image review is already in progress.");
      reviewing = true;
      try {
        if (!await authorize(file, form, send)) return null;
      } finally {
        reviewing = false;
      }
    } else {
      form.append("image", file, file.name || "frame.jpg");
    }
    return fetch("/api/analyze", {
      method: "POST", redirect: "error", headers: { "X-CSRF-Token": csrf }, body: form,
    });
  }

  return { cloud, submit };
})();
