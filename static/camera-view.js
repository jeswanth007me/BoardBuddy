// Display only. Never resize the source stream or change sampling permissions.
(() => {
  const view = document.querySelector("#camera-view");
  const controls = document.querySelector(".camera-view-controls");
  const modes = controls.querySelectorAll("[data-camera-fit]");
  const fullscreen = controls.querySelector("#camera-fullscreen");
  const feedback = controls.querySelector("[role=status]");

  for (const button of modes) {
    button.addEventListener("click", () => {
      view.dataset.fit = button.dataset.cameraFit;
      for (const option of modes) option.setAttribute("aria-pressed", String(option === button));
    });
  }

  function sync() {
    const active = document.fullscreenElement === view;
    fullscreen.setAttribute("aria-pressed", String(active));
    fullscreen.textContent = active ? "Exit fullscreen" : "Fullscreen";
    feedback.textContent = "";
    if (active) view.append(controls);
    else view.after(controls);
    fullscreen.focus({ preventScroll: true });
  }

  if (!document.fullscreenEnabled || !view.requestFullscreen || !document.exitFullscreen) {
    fullscreen.disabled = true;
    fullscreen.title = "Fullscreen is unavailable in this browser or embedded view.";
    return;
  }
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement === view) await document.exitFullscreen();
      else await view.requestFullscreen();
    } catch {
      feedback.textContent = "Fullscreen unavailable. Try opening Studio in its own tab.";
    }
  });
  document.addEventListener("fullscreenchange", sync);
})();
