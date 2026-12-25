(() => {
  const status = document.querySelector("#launch-login-status");
  const error = document.querySelector("#launch-login-error");
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
  const ticket = new URLSearchParams(location.hash.slice(1)).get("ticket");

  history.replaceState(null, "", location.pathname + location.search);

  const fail = () => {
    status.hidden = true;
    error.hidden = false;
  };
  if (!csrf || !ticket || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) {
    fail();
    return;
  }

  fetch("/api/evaluation/login", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrf,
    },
    body: JSON.stringify({ ticket }),
  }).then(response => {
    if (!response.ok) throw new Error("Login link rejected.");
    return response.json();
  }).then(result => {
    if (result.next !== "/monitor") throw new Error("Unexpected login response.");
    location.replace(result.next);
  }).catch(fail);
})();
