# BoardBuddy MVP handoff · December 24, 2026

Work continues on `feature/documentary-mvp` from checkpoint `ed34a5a`. Google Fest is December 26. All December 24 previews have stopped. Real inference is disabled and the single household evaluation authorization is spent. No public deployment was made.

## What passed today

| Area | Evidence | Limit |
| --- | --- | --- |
| Phone authentication | The physical retest showed two successful QR redemptions, two WebRTC answers, zero HTTP 401 responses and a 58-second second connection. | Four HTTP 403 responses followed deliberate Studio room closure. They were cleanup requests with valid camera credentials. |
| Camera and microphone | The operator demonstrated continuous phone video, reconnection, local microphone activation and sampled camera frames. | Preview cadence and samples selected locally do not establish delivery to Gemini. |
| Gemini 4 Live voice | One authorized private household-object conversation. The operator reported excellent voice quality and natural interaction. The provider returned HTTP 200 for the grant and repeated application session checks succeeded. | The final Stop summary was unavailable. Exact camera delivery count, audio totals, timing and errors remain unknown. Visual understanding needs a controlled retest. |
| Native transcription | Implemented after the voice trial. Offline simulated events covered partial captions, speaker ordering, turn completion, interruptions, clipboard behavior and privacy. | Physical transcript accuracy and voice quality with captions enabled are unverified. There is no transcript of today's evaluation. |

The session fix prevents a late request carrying a retired cookie from clearing a freshly rotated camera cookie. A regression reproduced the failure before the fix. The phone now verifies its camera-only role before capture. Secure cookies, CSRF, scope restrictions and heartbeat checks remain in place.

## Current Studio boundaries

- Copilot's presentation pass and the shared microphone and speaker controls are integrated. Preserve `teacher-chat.js` before `monitor.js` and the existing consent, phone, logout and status elements. The ordinary Studio uses text chat and keeps Live disabled.
- Local tests reuse the existing audio and WebRTC paths. The phone preview runs independently of the 1 FPS sampler. Ordinary cloud photo review still requires single-use authorization for the exact frozen image, provider and session.
- The private Gemini lab uses separate routes and credentials. Its native captions use the same teacher bubble renderer. Copying is explicit and leaves the tab through the clipboard. No transcript is sent to Flask. See [evaluation evidence and procedure](LIVE_EVALUATION.md) and [reuse notices](OPEN_SOURCE_REUSE.md).

## December 25 priorities

1. Apply the Friendly Education redesign and move engineering diagnostics out of the main learning flow.
2. Make the camera panel full height with Fit and Fill modes. Verify both orientations and keep the teacher visible.
3. Bring natural voice and conversation into one authorized student-facing Studio design. Keep real Gemini access isolated to eligible adults in professional evaluation. Resolve audience eligibility before any broader use.
4. Obtain fresh approval for one transcription and visual-understanding trial. Recheck free-tier quota, billing, region and audience. Record only sanitized counters and observations. Compare visible object changes against spoken answers.
5. Prepare stable free HTTPS hosting with an anonymous landing page and protected AI access. Resolve the deployment blockers below before release.
6. Rehearse the Google Fest demonstration on the venue network with an offline backup.

## Controlled rehearsal

Use one adult professional evaluator with synthetic inventory and a non-sensitive bench. Run a single Flask process with fresh server secrets, BOARDBUDDY_LIVE_MOCK=1, BOARDBUDDY_OFFLINE_MEDIA=1, BOARDBUDDY_OFFLINE_MINUTES=10, Ollama default and debug off. Omit Gemini credentials, approval and evaluation variables. Bind only to loopback, use private HTTPS forwarding, and suppress request logs including QR query strings. Verify private port visibility before opening the link. Use a fresh private password for each preview and remove it on shutdown. Keep both devices on the same trusted Wi-Fi. Codespaces may require GitHub authentication on both devices.

1. In the dashboard confirm a fixture part, review and accept a plan. Open /monitor. Check that the phone preview is continuous after pairing and phone permission, before microphone or frame consent.
2. Opt into the microphone and start the test. Confirm audio counts increase and selected frames stay at zero. Select Phone and separately enable frames. Confirm the preview stays smooth while the selected count increases at most once a second. No manual scans.
3. Change the viewed step. Check stage and step beside the counters. The server refreshes confirmed parts every three seconds. A mismatched accepted plan requires refreshing Studio. Test tone and interruption exercise playback only. No model hears questions or produces answers.
4. Revoke frames. Verify audio continues, the selected count freezes and the preview remains. Stop and check devices, then sign out. End the process to clear in-memory inventory. Record counts and qualitative observations only.

The local peer exercises Gemini setup, JSON audio/video/text inputs, and mocked reply events. It cannot validate provider compatibility, comprehension, latency or speech quality. The injected reply tests use synthetic PCM. The original audio-only lab and the household lab are both disabled. Cloud images still require one authorization per exact frozen image, session and provider. The separate [private multimodal lab](LIVE_EVALUATION.md) requires verified provider terms, a restricted adult professional audience and fresh authorization. Never enable a camera by changing the audio lab's environment.

## Free HTTPS deployment plan

Use a single [Render Free web service](https://render.com/docs/free) with its stable onrender.com address and managed TLS. Free instances sleep after 15 idle minutes, share 750 monthly instance hours per workspace and can restart. No uptime guarantee. Check remaining build, bandwidth and runtime allowances, use a workspace without a payment method and decline paid upgrades. Open the site before the demonstration. Keep a local rehearsal available.

- After approval for deployment and dependencies, follow [Render's Flask guide](https://render.com/docs/deploy-flask). Pin a reviewed Gunicorn version, build with `pip install -r requirements.txt` including that pin, and start with `gunicorn --workers 1 --threads 8 --bind 0.0.0.0:$PORT app:app` behind Render TLS. Disable automatic deploys and access logging. Never expose the Flask development server. Verify platform log redaction for QR invitations before enabling pairing.
- First release only the standalone public landing at /, with HTTP 200 as health check. Keep authenticated /dashboard, /monitor and every API protected. The current / redirects anonymous visitors to login. Add and test anonymous landing access before release. Use the public HTTPS URL directly without GitHub authentication or any development password. Keep demo access invitation-only. Do not put a Gemini key on the landing service.
- Store fresh Flask secrets and a dedicated operator credential in service secrets. Preserve Secure, HttpOnly and SameSite cookies, CSRF, request limits, login throttling and provider locks. Verify forwarded header trust and throttling under the hosting proxy. Never trust arbitrary forwarded IPs. Restrict allowed hosts. Test anonymous denial, QR scope, expiry, CSRF rejection, no-store headers and rate limits.
- Sessions, signaling, grants and throttles are process-local. Restarts require login and pairing again. Inventory is process-wide. Keep one isolated operator until inventory and relay state are scoped per workspace. The native phone link is restricted to offline Studio and the separately authorized private multimodal lab. Signaling uses same-origin HTTPS polling and host-only ICE. No TURN or cross-network guarantee. Test the venue network for client isolation and use a trusted local hotspot if needed.
- Keep any future approved Gemini lab on a separate private origin with its own secrets and [evaluation lifecycle](LIVE_EVALUATION.md). The browser connects directly to Google by constrained WSS. A generic auto-restarting WSGI worker cannot enforce the single-run lab shutdown. No public Live access. Roll back by disabling the service, invalidating secrets and restarting the previous reviewed build with cloud features off.
