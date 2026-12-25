# Open-source provenance

## Phase 2A

- [Relay at 8fa8af47](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b) ([Apache 2.0](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/LICENSE)). Public stage-aware tutoring and inventory review informed the separation of planning from assembly. BoardBuddy retains its own Flask relay, consent controls and student-directed workflow. No Relay code, prompts, assets or private Ohmlet material were incorporated.
- [Agency Agents at dca2ec4d](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) ([MIT](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE), 2025 AgentLand Contributors). The Minimal Change Engineer, UX Architect and Code Reviewer definitions informed original working briefs. No agent files or scripts were copied or installed.

No third-party source was adapted in this phase. BoardBuddy's original code remains MIT-licensed. Before future reuse, obtain approval and record the exact upstream revision, paths, destination, changes and tests. For Apache 2.0 distributions include the license, retain applicable notices, mark changed files and carry forward applicable NOTICE material. Preserve MIT copyright and permission notices when distributing copies or substantial portions.

## AI assistance

OpenAI Codex and specialist subagents assisted with implementation, UX review, regression analysis, tests and documentation. Tests use synthetic fixtures and mocked inference. No live inference or model training was part of this work. For competition submission, disclose the tools, models and data actually used and credit external contributions.

## Phase 2B

- Relay (Apache 2.0, revision `8fa8af479a352459b7d4ca3ec88ff155aded060b`, linked above) informed the progression from a student goal to lesson selection, review and explicit acceptance. Dashboard and monitor show the goal separately from the accepted experiment. The teacher retains its existing stage restrictions. Student drafts stay out of model prompts.
- Agency Agents (MIT, revision `dca2ec4dfad654e7e0b355786aa79566ecdeb7d1`, linked above) informed the Rapid Prototyper, UX Architect and Code Reviewer briefs. OpenAI Codex and these subagents assisted with design, original Flask, Jinja, CSS and JavaScript implementation, review and regression tests.
- No upstream files, interface assets, prompts, dependencies or private Ohmlet material were copied or adapted. No upstream modifications or new third-party notices apply.

## Phase 2C

Reviewed Relay at [8fa8af47](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b) (Apache 2.0) for these architectural patterns.

- `frontend/components/ohmlet/views/LiveTutorView.tsx` informed the camera-first workspace and contextual guidance.
- `frontend/components/ohmlet/views/LessonRunner.tsx` informed explicit student-driven progression. Studio displays the step being viewed without marking it complete.
- `frontend/hooks/useLiveBridge.ts` informed the separation of connection state and conversation. Studio keeps the existing authenticated Flask relay and independent text chat.

No external code, prompts, assets, voice transport or dependencies were incorporated or modified. The shared SVG renderer comes from BoardBuddy’s own dashboard. OpenAI Codex and the UX Architect, Rapid Prototyper and Code Reviewer subagents assisted with layout, implementation, accessibility review and tests.

## Phase 3A.1

Reviewed [Relay revision 8fa8af479a352459b7d4ca3ec88ff155aded060b](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b) by faith-ogun and Relay contributors. The project owner authorized small Apache-2.0 adaptations for this phase.

- Adapted only [`playAudioChunk` in frontend/hooks/useLiveBridge.ts](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/frontend/hooks/useLiveBridge.ts) into `LiveAudio.play` in `static/live-audio.js`. Retained the incremental Web Audio scheduling approach. BoardBuddy reads raw little-endian PCM bytes, shares an audio context, limits queued duration and source count, and cancels scheduled playback on interruption. The destination marks the modification. See [the full upstream Apache 2.0 license](licenses/Relay-Apache-2.0.txt). The hook carries no separate copyright header and the pinned tree contains no NOTICE file.
- Inspected `backend/live-bridge/app/main.py`, `backend/live-bridge/app/ohmlet_live_agent/agent.py` and `backend/live-bridge/app/resilience.py` for transport lifecycle, teacher scope and failure handling. No backend source, prompts, credentials, UI or dependencies were imported.
- OpenAI Codex with AI Engineer, Rapid Prototyper and Code Reviewer specialists assisted with the protocol, audio handling, integration, regression tests and review. Tests use mock transports and synthetic audio. No real inference was performed.

### Offline validation boundary

`BOARDBUDDY_LIVE_MOCK=1` exposes the authenticated Studio test after Flask starts. It defaults to off. This flag cannot enable Gemini. The two-minute simulation requires a fresh microphone opt-in and Start. Optional camera consent permits counting changes to the relay sequence number only. The simulation never reads pixels, grants single-image consent or controls the separate phone relay. Stop the phone camera on the phone.

The browser sends only control metadata to Flask. The mock discards PCM and generates no AI reply. Tests inject audio and interruption messages. A disconnect requires a new explicit start. An unacknowledged session stop can block another test until the grant expires. Existing text chat and photo review remain separate.

The protocol references Google's [Live API](https://ai.google.dev/api/live), [capabilities](https://ai.google.dev/gemini-api/docs/live-guide), [session management](https://ai.google.dev/gemini-api/docs/live-session) and [ephemeral token guide](https://ai.google.dev/gemini-api/docs/ephemeral-tokens). Before any real integration, check [age, audience and regional terms](https://ai.google.dev/gemini-api/terms), [pricing](https://ai.google.dev/gemini-api/docs/pricing) and [project limits](https://ai.google.dev/gemini-api/docs/rate-limits). Real connections, provider tokens and continuous camera sharing remain disabled and require separate review and approval.

## Phase 3A.2

Rechecked [Relay at 8fa8af479a352459b7d4ca3ec88ff155aded060b](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b) (Apache 2.0). The session resumption configuration in `backend/live-bridge/app/main.py`, failure handling in `backend/live-bridge/app/resilience.py` and reconnect cleanup in `frontend/hooks/useLiveBridge.ts` informed the design. BoardBuddy uses one same-model resume attempt and never retries a quota rejection. The Phase 3A.1 playback adaptation and [license](licenses/Relay-Apache-2.0.txt) remain in place. No additional source, prompts, dependencies or assets were imported.

OpenAI Codex and the AI Engineer, Minimal Change Engineer and Code Reviewer specialists assisted with implementation, mock tests, review and documentation. Protocol references include Google's [ephemeral credentials](https://ai.google.dev/gemini-api/docs/ephemeral-tokens), [WebSocket API](https://ai.google.dev/api/live) and [session management](https://ai.google.dev/gemini-api/docs/live-session). Candidate country codes were derived from the [available regions](https://ai.google.dev/gemini-api/docs/available-regions) with a conservative exclusion of paid-only regions. Recheck the current terms before any activation. See [evaluation boundaries](LIVE_EVALUATION.md).

## Shared Codex and Claude Code workflow

The [Agency Agents reference](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) (MIT, 2025 AgentLand Contributors) remains pinned to the Phase 2A revision. OpenAI Codex used BoardBuddy’s existing role briefs and project history to write five original Claude Code specialist definitions. No upstream prompts, scripts or configuration files were copied or installed. Claude Code was not launched.

## Private voice evaluation review, 2026-12-18

OpenAI Codex, AI Engineer and Code Reviewer reviewed the existing implementation, tightened per-process approval and added offline regressions. Consulted Google’s [terms effective March 23, 2026](https://ai.google.dev/gemini-api/terms), [regions](https://ai.google.dev/gemini-api/docs/available-regions), [Gemini 4 Live](https://ai.google.dev/gemini-api/docs/models/gemini-4-live), [3.1 preview](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-live-preview) and [v1beta ephemeral tokens](https://ai.google.dev/gemini-api/docs/ephemeral-tokens) as read on the review date. Reference only. No external code, licensed assets or samples incorporated.

Codex added an operator-controlled no-resumption setting, sanitized Stop diagnostics and offline regression checks for the single-conversation evaluation. No additional external code was used.

## Phase 3A.3 private authorization preflight, 2026-12-18

Codex, AI Engineer and Code Reviewer assisted with private proxy experiments, isolated preflight, diagnostics, shutdown and tests. Consulted GitHub’s [Codespaces port forwarding documentation](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace) as accessed on the review date for private HTTPS client authentication. Header handling was measured on the private Codespace. No external source code or assets were adapted, so no additional licenses or notices apply.

Codex compared the browser and private tunnel diagnostics and added fixed route classifications, a private lab link and regression tests. No external code or assets were used.

Codex documented the evaluator’s JioFiber DNS observation, Chrome Secure DNS workaround and successful offline browser preflight from sanitized local diagnostics. No external code, assets or dependencies were added.

Codex added transient activity timing estimates and allowlisted Stop metrics with mocked tests. No external code or assets were added.

## Phase 3A.4 checkpoint, 2026-12-18

Codex verified the measurement summary against the private evaluation’s sanitized events and documented shutdown and open issues. No provider responses, recordings, credentials, external code or assets were incorporated in the checkpoint.

## Phase 3A.5 offline audio reliability

Codex, the AI Engineer and the Code Reviewer investigated the checkpoint counters and tested playback with synthetic samples. Codex consulted Google's [Live API reference](https://ai.google.dev/api/live) for interruption and turn completion ordering. No external source was copied. Changes to BoardBuddy’s existing Relay-derived playback function cover sample-frame limits, scheduling failure cleanup and cancellation counts. The existing Apache-2.0 attribution and upstream revision in `static/live-audio.js` are retained. No new dependencies or licenses were added.

## Phase 3B.1 offline phone pairing, 2026-12-23

Codex coordinated the Minimal Change Engineer, AI Engineer and Code Reviewer on the direct phone client, Studio media lifecycle, signaling checks and synthetic regressions. The work builds on BoardBuddy checkpoint `45a3b63` and the previously documented Relay architecture (Apache 2.0, revision `8fa8af479a352459b7d4ca3ec88ff155aded060b`). Connection state stays separate from teaching and inference. No additional external source was copied or adapted.

Codex extended the isolated preview with an opt-in ten-minute duration, local inter-frame and decode timings, and immediate notification of fresh frames to the existing throttled selector. No additional external source was used.

### Local QR pairing

Codex implemented an original browser QR encoder for version 6-L, the authenticated invitation handoff and the pairing lifecycle tests. The preinstalled [qrcode-terminal 0.12.0](https://www.npmjs.com/package/qrcode-terminal/v/0.12.0) (Apache 2.0) served only as an independent test reference. Its version 6-L mask 0 output for a synthetic URL was hashed for a regression fixture. No library source was copied, modified or shipped. Pairing uses no external QR service or new runtime package.

### Restricted camera sessions and native video

Codex added a camera-only session redeemed from the existing QR invitation and a receive-only Studio video transceiver. The phone sends a camera track only after sharing consent. The existing authenticated JPEG data channel remains an explicit fallback. The preview requests 24 FPS and reports observed presentation rate and an estimated delay when the browser supplies capture timestamps. No additional source or dependency was used.

## Relay teaching and visual checks, 2026-12-23

The project owner authorized direct adaptation from [faith-ogun/Relay at 8fa8af479a352459b7d4ca3ec88ff155aded060b](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b). Credit goes to faith-ogun and Relay contributors. Codex fetched this exact public Git commit, inspected each source and test below, and adapted the portions described here. The [root LICENSE](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/LICENSE) matches the [bundled Apache License 2.0](licenses/Relay-Apache-2.0.txt) byte for byte. The pinned tree has no nested license or NOTICE file. The listed files carry no separate copyright or licensing terms. The Apache terms apply to the adapted portions. Retain this record, change notices and the bundled license in distributions. No private Ohmlet code, assets, upstream dependencies or third-party service infrastructure were imported.

| Public Relay source at the pinned revision | BoardBuddy adaptation |
| --- | --- |
| `backend/live-bridge/app/ohmlet_live_agent/agent.py` | `ai/relay_teacher.py` and `ai/live.py` adapt the pace, uncertainty, stage boundaries, one-connection guidance and short spoken answers from `OHMLET_INSTRUCTION`. Removed claims of camera access, automatic verification, persona, simulation, and assumptions about the hardware. |
| `backend/live-bridge/app/ohmlet_live_agent/tools.py` | Reused the `explain_concept` rules and `identify_component` answer format in the teacher instruction. No extra model calls, generated sketches or tool dispatch. |
| `backend/live-bridge/app/main.py`, `backend/live-bridge/app/validation.py` | Adapted the stage prefix, valid stages and `normalize_stage` for the existing Flask chat turn. BoardBuddy derives the stage from the accepted catalog entry and viewed step. No student-supplied stage override. The current plans have no separate coding step. |
| `frontend/hooks/useLiveBridge.ts` | `static/live-engine.js` adapts `handleEvent` and the `sendFrame` image envelope. `static/live-frames.js` integrates the capture guards from `grabFrame`. Camera events stay in the in-browser mock, use a bounded binary JPEG and require revocable consent. Retains the earlier `playAudioChunk` port and native WebRTC preview. |
| `frontend/components/ohmlet/views/LiveTutorView.tsx` | Reused the stage vocabulary, manual `KitCheck` flow and visible part count in `ai/relay_teacher.py` and `static/monitor.js`. Existing Studio frame selection replaces the React camera ref. |
| `frontend/components/ohmlet/views/LessonRunner.tsx` | Adapted the step index queue and `handleContinue` requeue in `static/monitor.js`. The student chooses to revisit a step. No automatic mastery, scoring or inference of completion. |
| `backend/vision-verifier/app/main.py`, `backend/vision-verifier/app/validation.py` | `ai/relay_vision.py` ports both vision prompts, response fields, `clean_parts`, `_clamp01`, identification bounds and `_normalize_inventory`. Dataclasses replace Pydantic. Omitted, contradictory or unknown results default to unsure. Replaced readiness with visibility and dropped free-form readiness feedback. |
| `backend/live-bridge/app/resilience.py` | `ai/relay_resilience.py` retains the dependency-free circuit breaker for each manual check. Removed logging and retry machinery. Ollama still owns the inference lock and timeouts. |
| `backend/live-bridge/tests/test_validation.py`, `backend/live-bridge/tests/test_resilience.py`, `backend/vision-verifier/tests/test_verifier.py` | `tests/test_relay_ports.py` ports stage validation, breaker transitions, expected-parts anchoring, conflicting readiness, all-visible and LDR identification fixtures to unittest and mocked Flask requests. The pinned tree contains no matching frontend test files. BoardBuddy adds Node tests for the browser adaptations. |

### Integration and UI handoff

BoardBuddy adds the catalog step mapping and local-only form fields in `app.py` and `static/image-consent.js`. Manual kit checks retain only catalog names and normalized statuses as teacher context for up to two minutes, cleared on plan exit. No media or model notes enter that context. Ordinary scans and inventory confirmation remain separate. The restricted camera session and isolated offline preview cannot call the vision endpoints. Real Live evaluation remains audio-only and disabled by default.

The Studio redesign can style or reposition the controls in `templates/monitor.html`. Keep `identify-part` and `part-result` in the ordinary local camera view, `kit-check` and `kit-result` inside the accepted plan for local images only, and `review-step-btn` alongside step navigation. The scripts use these IDs and the existing teacher and media controls. No redesign stylesheet changes are part of this port.

## December 24 offline Studio integration

With owner approval, OpenAI Codex directly adapted [faith-ogun/Relay revision 8fa8af479a352459b7d4ca3ec88ff155aded060b](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b), Apache 2.0. The [bundled license](licenses/Relay-Apache-2.0.txt) matches the fetched root LICENSE byte for byte. No separate NOTICE was present. Retain the license and change notices.

- `frontend/hooks/useLiveBridge.ts` sendStageUpdate and `backend/live-bridge/app/main.py` upstream stage/image branches became `static/live-engine.js` updateLesson, `static/live-transport.js` Studio adapter and `ai/relay_teacher.py` studio_context. Flask validates session, accepted plan and viewed step. The local peer uses the Gemini JSON format with bounded, stripped JPEG bytes. No ADK or React dependencies.
- `backend/live-bridge/app/ohmlet_live_agent/agent.py` visual honesty and conversational timing and `tools.py` identify_component and explain_concept rules became the offline voice instruction in `ai/relay_teacher.py`. Removed automatic verification, inferred ratings and secondary calls.
- `backend/live-bridge/app/resilience.py` breaker and `backend/live-bridge/tests/test_resilience.py` cooldown/reset tests became the single-encoder guard in `static/live-frames.js` and fake-clock checks in `tests/live-frames.test.js`. Adapted the invalid stage case from `tests/test_validation.py` in that same upstream test directory. No retries. Codex added the Studio wiring, Flask authorization checks, synthetic protocol tests and deployment notes. No real inference.
- Consulted the [Live protocol](https://ai.google.dev/api/live), [Render Free limits](https://render.com/docs/free) and [Flask deployment guide](https://render.com/docs/deploy-flask) for reference only. No additional source or assets incorporated.

## December 24 restricted multimodal lab

OpenAI Codex reused the above Apache-2.0 Relay adaptations at `8fa8af479a352459b7d4ca3ec88ff155aded060b` for a separate private evaluation. The same Relay image dispatch and bounded JPEG path in `static/live-transport.js`, `static/live-engine.js` and `static/live-frames.js` now support a separately authorized ephemeral socket. Flask constrains `ai/relay_teacher.py` instructions to the accepted LED inventory step and selected catalog parts. No additional upstream code, assets or dependencies were imported. Existing notices and license apply. Codex assisted with the private templates, checks, mocked tests and procedure. Consulted Google's [Gemini 4 Live model](https://ai.google.dev/gemini-api/docs/models/gemini-4-live), [Live WebSocket protocol](https://ai.google.dev/api/live), [pricing](https://ai.google.dev/gemini-api/docs/pricing) and [terms](https://ai.google.dev/gemini-api/terms) for reference only.

Codex adapted the existing private lab for household-object questions using the same Relay-derived visual honesty and voice guidance. No additional external code, assets, dependencies or live inference were used.

## December 24 student-first UI adaptation

With project-owner approval, this presentation pass directly adapted compatible layout patterns from [Relay's `LiveTutorView.tsx`](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/frontend/components/ohmlet/views/LiveTutorView.tsx), [`LessonRunner.tsx`](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/frontend/components/ohmlet/views/LessonRunner.tsx) and their shared [styles](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/frontend/styles.css), at revision `8fa8af479a352459b7d4ca3ec88ff155aded060b` (Apache 2.0). The camera-led teaching workspace and focused current-step presentation were adapted in `templates/monitor.html` and `static/studio.css`; mobile camera framing was adapted in `static/camera.css`. Existing IDs, script contracts, consent controls, session states and safety warnings remain unchanged. The diagnostics disclosures in `templates/live_multimodal.html` and `templates/monitor.html`, plus the associated `static/live-multimodal.css` and `static/phone-link.css` presentation refinements, are BoardBuddy-specific. The welcome-mode polish in `static/welcome.css` is also original BoardBuddy styling. No React, Tailwind code, upstream assets, prompts or dependencies were copied or added. The existing [Apache license copy](licenses/Relay-Apache-2.0.txt) and upstream attribution above remain applicable; AI assistance was used for the adaptation.

Codex connected Copilot's Studio audio row to the existing local session controllers and Relay-derived playback interruption. The shared controls reuse BoardBuddy's existing consent and playback paths. No new external code, assets, dependencies or provider access were added. Flask and Node tests cover mode isolation and control state.

Codex investigated the phone preview timers and added offline QR, heartbeat, permission and connection tests. Studio starts its preview timer upon receiving the answer. Phone capture retains its original independent deadline. No extra third-party code or assets were used.

For the DevFest demonstration launcher and passwordless Studio handoff, Codex consolidated operator review into one explicit offline preparation confirmation and documented the existing Codespaces region secret, single-use login flow and Start-gated Live session. No external code, assets, dependencies, provider requests or Render settings were added or changed.

Codex reproduced a delayed anonymous response clearing the rotated phone cookie using Flask's test client. The session fix, post-redemption camera-role check and deleted-room cleanup use existing BoardBuddy code. No additional external material, dependencies or inference were used.

## December 24 native live transcription

OpenAI Codex adapted the existing [Relay useLiveBridge.ts handleEvent and pushTranscript](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/frontend/hooks/useLiveBridge.ts) approach at revision 8fa8af479a352459b7d4ca3ec88ff155aded060b (faith-ogun and contributors, [Apache 2.0](licenses/Relay-Apache-2.0.txt)). The modified event path in static/live-engine.js reads native speaker transcripts, skips duplicate model text and suppresses interrupted output. BoardBuddy's shared bubble renderer, in-memory incremental updates, clipboard action and synthetic tests replace the React state and final-only behavior. No new dependencies or upstream assets. Consulted the [Gemini Live protocol](https://ai.google.dev/api/live) and [audio transcription guide](https://ai.google.dev/gemini-api/docs/live-guide#audio-transcription) for the native setup and event fields. No new provider session was used for this change.

## December 25 Studio integration

OpenAI Codex reused BoardBuddy’s existing adaptations of [Relay](https://github.com/faith-ogun/Relay/tree/8fa8af479a352459b7d4ca3ec88ff155aded060b) by faith-ogun and contributors, revision 8fa8af479a352459b7d4ca3ec88ff155aded060b, under [Apache 2.0](licenses/Relay-Apache-2.0.txt). The private Studio shares the camera panel, voice controls, teacher bubbles, native caption events, playback interruption and bounded frame dispatch. Flask binds the confirmed catalog lesson and active intent to the session setup. Existing notices apply. No new upstream material or dependencies were imported.

Codex integrated the existing Friendly Education styles and shared Studio controls, added browser-native camera framing and fullscreen behavior, and connected playback completion to the Live status display. Mock tests exercise the controls and transcript path. The existing Relay playback and caption attribution above applies. No additional external code, assets, dependencies or provider calls were used.

### December 25 MVP freeze

OpenAI Codex updated the existing Relay-derived PCM handler and playback code above for MIME whitespace, suspended output and local diagnostics. Codex connected BoardBuddy’s existing upload consent and Gemini adapter to teacher attachments and added mocked regressions. The same revision, license and notices apply. No new external source or assets were imported.

OpenAI Codex reused the existing BoardBuddy session dialog in the isolated audio lab and checked microphone-only consent, dismissal and camera isolation with mocked tests. No new third-party code or assets were added.

### Offline speaker diagnosis

OpenAI Codex compared b509f22 and the working tree with the existing [Relay audio hook](https://github.com/faith-ogun/Relay/blob/8fa8af479a352459b7d4ca3ec88ff155aded060b/frontend/hooks/useLiveBridge.ts) at revision 8fa8af479a352459b7d4ca3ec88ff155aded060b, Apache 2.0. The offline check uses original synthetic beeps and BoardBuddy's existing mock transport and player. It changes the requested context rate for comparison. No new upstream code, recordings or dependencies were incorporated.

OpenAI Codex connected the existing synthetic speaker fixture to the active offline Studio mock engine and microphone context for comparison with standalone playback. Added a regression for continued capture, mute and independent cleanup. No upstream code, new assets or dependencies were imported.

### Final Studio UI freeze

OpenAI Codex reused BoardBuddy’s own Studio styles and controls to separate lesson choice from the compact consent dialog, combine eligibility and disclosure, and retain independent media permissions. Added rendered-template and mocked control tests. No external material, new dependencies or provider requests were used for these UI changes.

### Final release preparation

OpenAI Codex verified the consent UI offline with a temporary [portable Chromium distribution](https://www.npmjs.com/package/@sparticuz/chromium/v/158.0.1) (package 158.0.1, MIT packaging, Chromium 158.0.8127.0 under its BSD-style and third-party licenses). The published package integrity was checked. The unmodified executable stayed outside the project and is not distributed. No setup scripts or new browser dependencies were added to the application. Codex reviewed [Render's blueprint reference](https://render.com/docs/blueprint-spec), [free service constraints](https://render.com/docs/free) and Google's terms, regions and pricing linked in DEPLOYMENT.md on December 25, 2026. These are documentation references only. Codex prepared the hosted configuration, existing adapter gates, mocked tests and release instructions. The Render manifest uses [Gunicorn 27.0.1](https://pypi.org/project/gunicorn/27.0.1/) as an unmodified MIT-licensed dependency. No provider inference or deployment was performed.
