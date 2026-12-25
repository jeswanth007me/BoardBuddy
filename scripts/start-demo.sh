#!/usr/bin/env bash
set -euo pipefail
umask 077

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
PYTHON=/tmp/boardbuddy-venv/bin/python
PORT=5081
MODE="${1:-}"
SERVER_PID=""
CREDENTIAL_FILE=""
LOGIN_TOKEN=""

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM HUP
  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill -INT "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [[ -n "$CREDENTIAL_FILE" && -f "$CREDENTIAL_FILE" ]]; then
    rm -- "$CREDENTIAL_FILE"
  fi
  unset LOGIN_TOKEN BOARDBUDDY_LIVE_LOGIN_TOKEN_HASH
  exit "$exit_code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

usage() {
  cat <<'EOF'
Usage:
  bash scripts/start-demo.sh preflight
  bash scripts/start-demo.sh live

preflight starts the provider-key-free, no-provider browser check.
live requires fresh operator confirmations, then prints a five-minute, single-use Studio login link.
Both modes bind localhost:5081 and keep the Codespaces port private.
EOF
}

fail() {
  printf 'BoardBuddy demo: %s\n' "$1" >&2
  exit 1
}

confirm_live_preparation() {
  local answer
  cat <<'EOF'
Before starting the private demonstration, verify all of the following:
  - The evaluator is an adult professional and the audience is restricted.
  - Both actual locations match the reviewed region configuration.
  - This project has no billing account and has free-tier Gemini 4 Live quota.
  - You reviewed Google's applicable terms and data use, including human review
    and product improvement, and will exclude personal, student and confidential data.
  - You authorize one private audiovisual attempt, up to 120 seconds, with no retry or fallback.
EOF
  read -r -p "If every item is confirmed, enter yes once: " answer ||
    fail "Confirmation was not provided."
  [[ "$answer" == "yes" ]] || fail "Preparation was not confirmed; no server started."
}

if [[ "$MODE" == "--help" || "$MODE" == "-h" ]]; then
  usage
  exit 0
fi
[[ "$MODE" == "preflight" || "$MODE" == "live" ]] || { usage >&2; exit 2; }
[[ $# == 1 ]] || { usage >&2; exit 2; }

[[ -x "$PYTHON" ]] || fail "Expected existing virtualenv at /tmp/boardbuddy-venv/bin/python."
command -v gh >/dev/null 2>&1 || fail "GitHub CLI (gh) is required to enforce private port visibility."
command -v curl >/dev/null 2>&1 || fail "curl is required for the local readiness check."
[[ -n "${CODESPACE_NAME:-}" && "$CODESPACE_NAME" =~ ^[a-z0-9-]+$ ]] ||
  fail "Run this inside the intended GitHub Codespace."
[[ "${RENDER:-}" != "true" ]] || fail "This launcher is only for Codespaces, not Render."
LIVE_REGION="${BOARDBUDDY_LIVE_REGION:-}"
[[ "$LIVE_REGION" =~ ^[A-Z]{2}$ ]] ||
  fail "The reviewed BOARDBUDDY_LIVE_REGION Codespaces secret is unavailable or invalid."
export BOARDBUDDY_LIVE_REGION="$LIVE_REGION"
gh auth status --hostname github.com >/dev/null 2>&1 ||
  fail "Authenticate gh in this Codespace before starting the private demo."

if [[ "$MODE" == "live" ]]; then
  [[ -n "${GEMINI_API_KEY:-}" ]] || fail "The existing GEMINI_API_KEY Codespaces secret is unavailable."
  confirm_live_preparation
fi

cd "$ROOT"
unset BOARDBUDDY_HOSTED
unset BOARDBUDDY_LIVE_MOCK BOARDBUDDY_OFFLINE_MEDIA BOARDBUDDY_LIVE_HOUSEHOLD
unset BOARDBUDDY_LIVE_APPROVED BOARDBUDDY_LIVE_REVIEWED BOARDBUDDY_LIVE_VIDEO_APPROVED
unset BOARDBUDDY_LIVE_LINK_LOGIN BOARDBUDDY_LIVE_LOGIN_TOKEN_HASH
unset BOARDBUDDY_DEMO_APPROVED BOARDBUDDY_DEMO_REGION BOARDBUDDY_DEMO_HOST_REGION
unset BOARDBUDDY_CHAT_APPROVED BOARDBUDDY_TEACHER_VISION_APPROVED
unset BOARDBUDDY_LIVE_PREFLIGHT BOARDBUDDY_LIVE_CHOICE

if [[ "$MODE" == "preflight" ]]; then
  unset GEMINI_API_KEY
  export BOARDBUDDY_LIVE_PREFLIGHT=1
else
  export BOARDBUDDY_LIVE_APPROVED=1
  export BOARDBUDDY_LIVE_REVIEWED=private-adult-professional-free-tier
  export BOARDBUDDY_LIVE_VIDEO_APPROVED=one-private-av-session
  export BOARDBUDDY_LIVE_LINK_LOGIN=1
fi

generated="$("$PYTHON" -c 'import secrets; print(secrets.token_hex(32)); print(secrets.token_urlsafe(24)); print(secrets.token_urlsafe(24))')"
mapfile -t temporary_credentials <<<"$generated"
unset generated
[[ "${#temporary_credentials[@]}" == 3 ]] || fail "Could not create fresh temporary credentials."
export BOARDBUDDY_SECRET_KEY="${temporary_credentials[0]}"
export BOARDBUDDY_PASSWORD="${temporary_credentials[1]}"
export BOARDBUDDY_EVALUATOR_PASSWORD="${temporary_credentials[2]}"
unset temporary_credentials

export BOARDBUDDY_LIVE_EVALUATION=1
export BOARDBUDDY_LIVE_MULTIMODAL=1
export BOARDBUDDY_LIVE_PRIMARY=gemini-4-live
export BOARDBUDDY_LIVE_FALLBACK=gemini-3.1-flash-live-preview
export BOARDBUDDY_LIVE_CHOICE=primary
export BOARDBUDDY_LIVE_NO_RESUME=1
export BOARDBUDDY_LIVE_CODESPACES=1
export BOARDBUDDY_LIVE_ORIGIN="https://${CODESPACE_NAME}-${PORT}.app.github.dev"
export BOARDBUDDY_HOST=127.0.0.1
export BOARDBUDDY_PORT="$PORT"

if [[ "$MODE" == "live" ]]; then
  generated_login="$("$PYTHON" -c 'import hashlib,secrets; token=secrets.token_urlsafe(32); print(token); print(hashlib.sha256(token.encode("ascii")).hexdigest())')"
  mapfile -t login_credentials <<<"$generated_login"
  unset generated_login
  [[ "${#login_credentials[@]}" == 2 ]] || fail "Could not create the one-use login link."
  LOGIN_TOKEN="${login_credentials[0]}"
  export BOARDBUDDY_LIVE_LOGIN_TOKEN_HASH="${login_credentials[1]}"
  unset login_credentials
  [[ "$LOGIN_TOKEN" =~ ^[A-Za-z0-9_-]{43}$ &&
     "$BOARDBUDDY_LIVE_LOGIN_TOKEN_HASH" =~ ^[0-9a-f]{64}$ ]] ||
    fail "Could not create a valid one-use login link."
else
  CREDENTIAL_FILE="$(mktemp "${TMPDIR:-/tmp}/boardbuddy-demo-credentials.XXXXXXXX")"
  chmod 600 "$CREDENTIAL_FILE"
  printf 'Studio URL: %s/monitor\nEvaluator password: %s\n' \
    "$BOARDBUDDY_LIVE_ORIGIN" "$BOARDBUDDY_EVALUATOR_PASSWORD" >"$CREDENTIAL_FILE"
fi

"$PYTHON" - <<'PY'
import os
import app

assert app.app.config["HOSTED"] is False
assert app.app.config["LIVE_EVALUATION"] is True
assert app.app.config["LIVE_MULTIMODAL"] is True
assert app.app.config["LIVE_MOCK"] is False
assert app.app.config["OFFLINE_MEDIA"] is False
assert app.codespaces_origin() == os.environ["BOARDBUDDY_LIVE_ORIGIN"]
assert app.live.configured(app.app.config)
assert app.live_link_login_mode() == (os.environ.get("BOARDBUDDY_LIVE_LINK_LOGIN") == "1")
if app.app.config["LIVE_PREFLIGHT"]:
    assert "GEMINI_API_KEY" not in os.environ
    assert "BOARDBUDDY_LIVE_APPROVED" not in os.environ
    assert "BOARDBUDDY_LIVE_VIDEO_APPROVED" not in os.environ
else:
    assert os.environ["BOARDBUDDY_LIVE_CHOICE"] == "primary"
    assert os.environ["BOARDBUDDY_LIVE_VIDEO_APPROVED"] == "one-private-av-session"
print("Configuration valid; no provider request made.")
PY

if ! "$PYTHON" - "$PORT" <<'PY'
import socket
import sys

sock = socket.socket()
try:
    sock.bind(("127.0.0.1", int(sys.argv[1])))
except OSError:
    raise SystemExit(1)
finally:
    sock.close()
PY
then
  fail "Port 5081 is already in use; stop its owner before retrying."
fi

printf 'Starting %s mode on localhost:%s; no provider request is made at startup.\n' "$MODE" "$PORT"
"$PYTHON" app.py &
SERVER_PID=$!
unset BOARDBUDDY_SECRET_KEY BOARDBUDDY_PASSWORD BOARDBUDDY_EVALUATOR_PASSWORD
unset BOARDBUDDY_LIVE_APPROVED BOARDBUDDY_LIVE_REVIEWED BOARDBUDDY_LIVE_VIDEO_APPROVED
unset BOARDBUDDY_LIVE_LOGIN_TOKEN_HASH BOARDBUDDY_LIVE_LINK_LOGIN
if [[ "$MODE" == "live" ]]; then
  unset GEMINI_API_KEY
fi

ready=0
for _ in {1..60}; do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    wait "$SERVER_PID" || fail "The evaluation server exited during startup."
  fi
  if curl --silent --output /dev/null --max-time 1 "http://127.0.0.1:${PORT}/"; then
    ready=1
    break
  fi
  sleep 0.5
done
[[ "$ready" == 1 ]] || fail "The evaluation server did not become ready."

ports_json=""
for _ in {1..30}; do
  ports_json="$(gh codespace ports --codespace "$CODESPACE_NAME" \
    --json sourcePort,visibility)" || fail "Could not inspect Codespaces port visibility."
  port_found="$("$PYTHON" -c 'import json,sys; print(any(str(p.get("sourcePort")) == "5081" for p in json.load(sys.stdin)))' <<<"$ports_json")"
  [[ "$port_found" == "True" ]] && break
  sleep 0.5
done
[[ "$port_found" == "True" ]] || fail "Codespaces did not forward port 5081."

gh codespace ports visibility "${PORT}:private" --codespace "$CODESPACE_NAME" >/dev/null ||
  fail "Could not set port 5081 to private."
ports_json="$(gh codespace ports --codespace "$CODESPACE_NAME" \
  --json sourcePort,visibility)" || fail "Could not verify Codespaces port visibility."
visibility="$("$PYTHON" -c 'import json,sys; print(next((p.get("visibility","") for p in json.load(sys.stdin) if str(p.get("sourcePort")) == "5081"), ""))' <<<"$ports_json")"
[[ "$visibility" == "private" ]] || fail "Port 5081 is not confirmed private; the server will be stopped."

if [[ "$MODE" == "live" ]]; then
  printf '\033[1;32m'
  printf '================================================\n'
  printf '          BOARDBUDDY IS READY!\n'
  printf '================================================\n\n'
  printf 'OPEN THIS LINK IN YOUR BROWSER:\n\n'
  printf '%s/login#ticket=%s\n\n' "$BOARDBUDDY_LIVE_ORIGIN" "$LOGIN_TOKEN"
  printf '================================================\n'
  printf '\033[0m'
  unset LOGIN_TOKEN
  printf 'The link creates the evaluator session; no BoardBuddy password is needed.\n'
  printf 'Gemini is not contacted until the evaluator grants consent and presses Start.\n'
else
  printf 'Private Studio URL: %s/monitor\n' "$BOARDBUDDY_LIVE_ORIGIN"
  printf 'Temporary evaluator credentials: %s (mode 0600; removed at shutdown).\n' "$CREDENTIAL_FILE"
  printf 'Preflight has no Gemini key, approval, camera or microphone access.\n'
fi
printf 'The process auto-stops after the evaluation limit; press Ctrl+C to stop sooner.\n'
wait "$SERVER_PID"
