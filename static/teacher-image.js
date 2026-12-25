(() => {
  const get = id => document.querySelector("#teacher-" + id);
  const attach = get("attach");
  const picker = get("file");
  const panel = get("photo");
  const preview = panel.querySelector("img");
  const analyze = get("analyze");
  const remove = get("remove");
  const status = get("image-status");
  const send = analyze.dataset.send === "yes";
  let selection, url;

  function notice(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function clear() {
    selection = null;
    panel.hidden = true;
    preview.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    url = null;
    notice("");
  }

  attach.onclick = () => picker.click();
  remove.onclick = () => { clear(); attach.focus(); };
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    picker.value = "";
    clear();
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        !file.size || file.size > 8 * 1024 * 1024) {
      return notice("Choose a JPEG, PNG or WebP up to 8 MiB.");
    }
    selection = file;
    preview.src = url = URL.createObjectURL(file);
    try {
      await preview.decode();
      if (selection !== file) return;
      panel.hidden = false;
      if (imageWorkflow.cloud && !send) {
        analyze.disabled = true;
        notice("Gemini image analysis is disabled.");
      }
    } catch {
      if (selection !== file) return;
      clear();
      notice("Cannot open this image.");
    }
  };

  analyze.onclick = async () => {
    if (!selection || analyze.disabled) return;
    analyze.disabled = remove.disabled = attach.disabled = true;
    notice(send ? "Review the image before sending." : "Analyzing on the BoardBuddy host…");
    try {
      const response = await imageWorkflow.submit(selection, null, send);
      if (!response) return;
      const data = await response.json();
      if (!response.ok) return appendChatMessage("assistant", data.error || "Image analysis failed.", true);
      const lines = data.components.map(c => c.name + " — " + c.evidence + " " + c.uncertainty);
      appendChatMessage("assistant", [
        (send ? "Gemini" : "Ollama") + " · Photo review",
        lines.join("\n") || "No components identified.",
        "Confirm parts manually. A photo cannot verify electrical safety.",
      ].join("\n"));
      clear();
    } catch {
      appendChatMessage("assistant", "Image analysis unavailable. No result received.", true);
    } finally {
      notice("");
      analyze.disabled = remove.disabled = attach.disabled = false;
    }
  };
  window.addEventListener("pagehide", clear);
})();
