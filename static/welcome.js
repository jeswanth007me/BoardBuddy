(() => {
  const welcome = document.querySelector(".welcome");
  if (!welcome) return;

  const choices = welcome.querySelector("#welcome-choices");
  const editor = welcome.querySelector("#welcome-editor");
  const error = welcome.querySelector("#welcome-error");
  let previousChoice;

  async function save(data) {
    const controls = welcome.querySelectorAll("main button, main input, main textarea");
    controls.forEach(control => control.disabled = true);
    error.textContent = "";
    try {
      const response = await fetch("/api/intention", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]').content,
        },
        body: JSON.stringify(data),
      });
      if (response.ok && !response.redirected) {
        window.location.replace("/monitor");
        return;
      }
      error.textContent = response.status === 401
        ? "Your session ended. Reload to sign in again."
        : "Couldn’t save. Check your entries and try again.";
    } catch {
      error.textContent = "Couldn’t reach BoardBuddy. Check your connection and try again.";
    }
    controls.forEach(control => control.disabled = false);
  }

  for (const button of choices.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => {
      const mode = button.dataset.mode;
      if (mode === "discover") return save({ mode });
      previousChoice = button;
      error.textContent = "";
      choices.hidden = true;
      editor.hidden = false;
      for (const form of editor.querySelectorAll("form")) {
        form.hidden = form.dataset.editor !== mode;
        if (!form.hidden) form.querySelector("[required]").focus();
      }
    });
  }

  if (location.hash === "#cookbook" || location.hash === "#idea") {
    choices.querySelector(`[data-mode="${location.hash.slice(1)}"]`).click();
  }

  editor.querySelector("#welcome-back").addEventListener("click", () => {
    editor.hidden = true;
    choices.hidden = false;
    error.textContent = "";
    previousChoice.focus();
  });

  for (const form of editor.querySelectorAll("form")) {
    form.addEventListener("submit", event => {
      event.preventDefault();
      for (const field of form.querySelectorAll("[required]")) {
        if (!field.value.trim()) {
          field.focus();
          error.textContent = "Please enter more than spaces in this field.";
          return;
        }
      }
      save({ mode: form.dataset.editor, ...Object.fromEntries(new FormData(form)) });
    });
  }
})();
