# Restricted Gemini Live evaluation

The default application and the offline mock cannot provision Live credentials. The original audio-only evaluation requires a separate private HTTPS deployment with a single Flask process and a dedicated evaluator password. Its only application pages are login and the audio lab at `/monitor`. It does not serve the student workspace, image consent, relay or camera endpoints.

## Final combined acceptance and UI freeze

The operator reported all eight offline checks passed and subsequently reported a successful combined private evaluation. The sanitized log shows one successful issuance and 34 successful checks. The process exited with status zero and the temporary password was removed. No final Stop summary was retained. Device shutdown cannot be inferred from process exit. Approval is spent.

The physical pass preceded the compact dialog edits. The updated Studio begins without an experiment selection. In lesson mode open **Choose your experiment and confirm parts**, choose the experiment, confirm equipment actually present and accept the plan. **Start Gemini Live** opens a review. One unchecked box covers eligibility and processing disclosure. Grant microphone and, in combined mode, phone image access separately. Each media control starts off and can end the session on revocation. The server still checks every required field. Never reuse old approval. See [release checklist](RELEASE_CHECKLIST.md).

## Earlier private acceptance procedure

Previous approvals are spent. There is no retained browser trace of the silent run. Captions alone establish neither PCM delivery nor audible playback. Keep the existing eligibility, private HTTPS, free quota, no billing, single attempt and shutdown checks below. Do not collect raw logs, media, device names or transcripts.

1. With no credentials, use offline Studio to check continuous phone motion, then the local test tone, Speaker mute during playback, unmute and a fresh tone. Check tab/site sound, OS volume and default headphones or speakers. Confirm camera motion continues throughout. Stop both devices and the offline process.
2. Run credential-free audio-only preflight with camera disabled. After separate fresh authorization for a token and live inference, use the private **audio-only** lab with camera disabled, separate microphone consent and no resumption. Click Start once. Ask a short question and verify an audible native answer and distinct native captions on a transcription-enabled model. Mute mid-answer, check immediate silence and continuing captions, unmute and ask a new question. Interrupt the next answer and listen for stale audio. Stop on failure. No retry.
3. Read the output line before closing. Zero PCM with output captions warrants checking unsupported formats and upstream delivery. Compare above-threshold, muted, blocked, scheduled, ended, dropped and queue counters. A paused context requires a Speaker gesture. Ended sources indicate browser graph progress only. Check the actual output device and tab mute separately. Record pass/fail and counters only. Stop, verify device indicators off, process exit and closed port, clear temporary credentials and wait for expiry.
4. Check attachments separately in ordinary Studio. Preview JPEG, PNG and WebP, remove, reject oversized files and cancel review with zero transmissions. A real Gemini request requires separate operator approval, the Gemini image provider, server-only credentials, the dedicated BOARDBUDDY_TEACHER_VISION_APPROVED switch set to manual-gemini and explicit confirmation of the frozen image. Leave this switch absent by default. Only use an approved non-sensitive test image. Verify returned evidence and uncertainty in chat, no automatic confirmation and no replay. Shut down immediately after the approved attempt.

### Copilot handoff

Keep the phone controls independent of the teacher composer. Ordinary Studio uses teacher-attach, teacher-file, teacher-photo, teacher-analyze and teacher-remove. The attachment script owns only these controls and teacher-image-status. The private and offline sessions exclude uploads. studio-controls.js owns audio-mic-btn, audio-speaker-btn and audio-hint. Speaker controls reply audio only. Keep paired-video muted and never route its stream to the teacher speaker. Preserve the single chat-feed and the session owner's Stop behavior.

## December 25 Studio integration

The restricted multimodal process renders the shared Studio at `/monitor`. All earlier approvals are spent. The default LED inventory trial remains the reference procedure below. Any other exercise or step requires explicit review as part of a new authorization. Keep power disconnected.

The evaluator chooses Discover, Own idea or Cookbook and an optional short non-sensitive goal or title. Discover may start without a catalog project or confirmed parts; in that state the teacher can discuss concepts but must not give assembly or wiring instructions. To enter a guided build, select a catalog project, confirm actual parts and accept its plan. Step 1 requires at least one confirmed part; later steps require every listed part. Acceptance and disclosure apply to that snapshot. Editing it ends an active session. No student drafts, cookbook documents, progress or inventory are imported. The browser uses the existing `pair-*` controls, `eval-mode`, `eval-goal`, `eval-project`, `step-<project id>`, `lab-part` checkboxes, consent controls, `live-status`, `audio-mic-btn`, `audio-speaker-btn`, `audio-hint` and one `chat-feed`. Microphone stops both media streams during a run. Speaker mutes local playback while captions continue. Thinking marks a finished input transcript awaiting a response.

The ordinary offline Studio uses `BOARDBUDDY_OFFLINE_MEDIA=1` and `BOARDBUDDY_LIVE_MOCK=1` with no provider key or approval flags. It exercises the existing local media loopback, accepted lesson and active learning draft. It produces no model replies or native captions. Credential-free evaluator preflight separately checks admission with devices disabled.

### Integrated Studio physical check · pending fresh approval

1. Rehearse with the offline Studio first. Pair the phone and compare Fit (whole image), Fill (cropped edges), fullscreen and Escape. These controls change only local display. Confirm a camera-only session works without starting the microphone. Stop both devices before switching processes.
2. Use the credential-free preflight and approval procedure below. Reserve one attempt for a verified adult professional only. Keep Gemini disabled at the festival for students and any unverified audience. Do not record, copy real transcripts or use student media.
3. After separate authorization, use the integrated Studio for the LED inventory exercise. Confirm a moving preview, explicit media opt-ins and one Start. Open Advanced diagnostics only when checking frame counts. Confirm Listening, Thinking on a finished input transcript, Speaking during playback, and that the two speakers’ captions stay distinct. Mute and unmute the speaker. Interrupt a reply and check that cancelled audio stays silent. Ask for the current step. Do not change the lesson mid-run.
4. Clear camera consent to end the attempt. Verify Disconnected, no further audio or frame delivery, and the phone camera indicator off. Follow the shutdown procedure below even on failure. Record only pass/fail observations and bounded timings. No retries.

## December 24 private multimodal exception

The earlier audio-only rules continue to apply to the audio lab. The December 24 household authorization was used once and is spent. The procedure below requires new authorization before another token attempt or real media transmission. Ordinary uploads and cloud image reviews still require exact, single-use image authorization. No student access or background scans.

**Household-object trial.** Set `BOARDBUDDY_LIVE_HOUSEHOLD=1` in the private multimodal process for both preflight and any separately approved run. Skip all LED, plan and part selections below. This mode sends no inventory or experiment progress. Use a plain mug and spoon, ask what is visible, replace one object and ask what changed. Check that the teacher acknowledges unclear views. The same approval, disclosure, pairing, media, timing and shutdown rules apply. Omitting the flag retains the LED trial.

1. Keep Codespaces port 5081 private. Use one trusted adult professional on both devices. Verify the audience is restricted and the client is neither directed at nor likely to be accessed by minors. Verify both actual locations against [available regions](https://ai.google.dev/gemini-api/docs/available-regions) and the approval checklist below. The preview's IN region is a test setting only.
2. Use the credential-free preflight settings below plus `BOARDBUDDY_LIVE_MULTIMODAL=1` and `BOARDBUDDY_LIVE_NO_RESUME=1`. Leave `BOARDBUDDY_LIVE_VIDEO_APPROVED` absent. Use /monitor, verify the offline banner, select a sample part only in LED mode, check the simulated choices and run the check. This tests admission without a phone, media permissions, reservation or provider credentials. It cannot approve a real session.
3. Before a real run, independently verify no billing account is linked, free Gemini 4 Live quota is available, and the project and locations remain eligible. [Google's pricing](https://ai.google.dev/gemini-api/docs/pricing) lists free input and output for this model. Under the [unpaid service terms](https://ai.google.dev/gemini-api/terms), Google uses submitted content and generated responses to improve products. Human reviewers may read, annotate and process them. Exclude faces, bystanders, credentials, personal information, student data, third-party content and confidential material. Do not record the session. Stop if eligibility or billing is uncertain.
4. Require fresh, explicit operator approval for one token attempt and one Gemini 4 Live microphone and sampled camera conversation up to 120 seconds. Stop the preflight, remove its password and restart the isolated single-process server with fresh secrets and the real settings below. Unset preflight, offline media and mock. Keep both extra flags from step 2. Require primary `gemini-4-live`, choice `primary` and the additional server-only approval switch `BOARDBUDDY_LIVE_VIDEO_APPROVED=one-private-av-session`. Never reuse a credential or put it in chat. No retry, resumption or fallback.
5. Open the private /monitor in a visible top-level laptop tab. Sign in with the new evaluator password. For the LED trial, choose the LED indicator inventory step with power disconnected. Confirm only actual parts, accept the plan, attest professional eligibility and acknowledge data use and lesson sharing. Separately opt in to laptop audio and continuous phone samples. Connect phone, scan the QR on trusted Wi-Fi and match the code suffix. The private tunnel may require GitHub login on the phone. Start rear camera and explicitly share with the laptop. This grants preview only. Wait for moving video and check the FPS counter under Advanced diagnostics.
6. Choose **Start Gemini Live** once and permit the laptop microphone. Token issuance precedes the microphone prompt. The 120-second ceiling includes setup. The phone preview has its own two-minute limit starting earlier, so actual conversation time will be shorter. Check that the sent count increases under Advanced diagnostics. Ask which component is visible, change it, ask what changed, interrupt the answer and ask which step is active. Verify uncertainty with an obscured label. Never use a model answer as electrical clearance.
7. Stop all media or clear either consent. Laptop sampling, capture, playback and socket close locally. The phone stops locally on its own Stop, expiry, page hide or detected disconnect. Peer notification is network-dependent. Verify both indicators and use Stop on the phone if needed. No browser can recall submitted data or remotely revoke an issued token. Terminate the process, clear activation variables and temporary credentials, and retain only bounded timings and observations. A failed attempt consumes approval. Wait for expiry and obtain fresh authorization before another attempt.

## Credential-free browser preflight

Use the isolated process with `BOARDBUDDY_LIVE_EVALUATION=1`, `BOARDBUDDY_LIVE_PREFLIGHT=1`, and no mock, approval or Gemini key. The key and approval variables must be absent, including empty values. Supply a dedicated evaluator password, fresh server secrets, region, origin and the private forwarding settings below. Never reuse the preflight password for a cloud session.

Open the private HTTPS origin at exactly `/monitor` in a top-level browser tab. Sign in, check the professional evaluation and simulated consent boxes and choose **Run offline check**. A pass validates the same Start request through the model check and returns before reservation. No audio or transport scripts load. Browser permissions deny microphone, camera and display capture. The offline process can repeat this check without granting cloud access.

The dedicated server emits one sanitized JSON event per evaluation POST, including failed requests. It reports HTTP status, fixed category, proxy comparison flags, fixed route classifications, reservation, provider attempt and numeric upstream status when available. Do not collect console network traces, raw headers, passwords, grant contents or audio. An absent event cannot diagnose a request rejected before Flask.

## Phase 3A.3 browser acceptance, 2026-12-18

On the evaluator’s JioFiber connection, Chrome reported `DNS_PROBE_FINISHED_NXDOMAIN` for the private HTTPS link. GitHub listed the port as private, and the hostname resolved from the Codespace. The evaluator changed Chrome’s **Settings → Privacy and security → Security → Use secure DNS** provider to **Cloudflare**, reopened the private HTTPS `/monitor` page and completed the offline check. This is an observed workaround on that connection. The specific resolver responsible was not independently identified. No application DNS, proxy trust or port visibility change was required.

At 15:09 UTC the sanitized browser event recorded HTTP 200, category `preflight`, all eight Codespaces checks true, `reserved=false`, `provider_attempted=false` and no provider status. The browser used the external page. Flask received the expected rewritten loopback Host and Origin alongside the external referrer. Authentication, evaluator role, CSRF, simulated consent, camera exclusion and model selection passed. This check grants no permission to use a microphone or contact Gemini.

For a repeat DNS failure, compare the address with the private port’s GitHub browse URL. Open that exact HTTPS origin plus `/monitor` in a separate tab. A desktop localhost link can take a different route and fail the origin checks. Keep the port private and retain the existing checks.

## Phase 3A.4 verified audio exchange, 2026-12-18

One private, adult-only engineering evaluation in India used `gemini-4-live` on the confirmed free-tier project. The approved limit was one issuance attempt and one audio-only conversation of up to 120 seconds. Camera sharing, fallback and reconnection were disabled. Flask authorized Start, and the single provider token request returned HTTP 200. The browser sent microphone PCM and received AI reply audio. No provider or quota errors were recorded.

| Observation | Result | Interpretation |
| --- | --- | --- |
| Connection setup | 2,278 ms | WebSocket start to setup acknowledgement |
| First microphone PCM to first reply audio | 4,313 ms | Includes the evaluator’s speech and silence |
| Estimated speech end to first scheduled reply | 209 ms | Activity threshold and output latency estimate. Actual audible latency was not measured. |
| Session checks | 5 successful | Roughly 15–18 seconds suggested by the three-second check interval. Exact conversation duration was not recorded. |

Stop returned HTTP 200 with `end=stop`. The browser reported that capture started, cleanup was requested and all microphone tracks ended. Several local actions can trigger Stop, so the exact trigger is unknown. The server recorded `disabled`, exited with code 0 and closed the listener. The temporary password was absent. The lab retained no recording or transcript. This checkpoint contains only summarized results.

### Open issues

- The browser scheduled 34 audio chunks and dropped 3 of 37 (8.1% by chunk count). The cause, duration of lost audio and audible impact remain unknown. Playback quality needs listening confirmation.
- No interruption or barge-in timing was recorded. Responsiveness remains unverified.
- Context retention remains unverified. There was no evaluator confirmation of the recall result.

This authorization is spent. Any future live attempt requires fresh approval, a new isolated process and separate microphone consent.

## Phase 3A.5 offline reliability review

At checkpoint `6221cec`, only a false return from playback incremented `dropped`. The engine delivered nonempty, aligned PCM of at most 48,000 bytes and the caller accessed the active audio context immediately before playback. The 34 successful schedules could never exhaust the 64-source cap. Stop and interruption cleared scheduled sources separately. A Web Audio exception would have ended the session. Under these conditions, the one-second queue check explains the three rejections. The aggregate counts cannot distinguish an arrival burst, a stalled playback clock or a rounding error.

Synthetic tests use generated samples and a controlled clock. With eleven 125 ms chunks arriving together and the next 26 paced at 125 ms intervals, the one-second queue rejected three. Normal pacing rejected none. The private lab now accepts all 37 in this burst with a 1,500 ms limit. This is a constructed example, not a reconstruction of the original session. The first chunk still starts immediately. A deeper queue can increase the time before later audio plays under sustained bursts. A separate exact-fit test at two seconds reproduced the old floating-point rejection of chunk ten of ten 100 ms chunks. Admission now compares sample frames. The local mock retains its one-second default.

Interruption clears current and pending output, leaves microphone capture running and discards interrupted response audio through the [documented turnComplete boundary](https://ai.google.dev/api/live). If the boundary never arrives, output stays suppressed until it arrives or the session ends. There is no timer that could re-enable stale speech. Recovery and session closure are separate from barge-in. The one-conversation evaluation still prohibits reconnecting.

| Sanitized Stop fields | Meaning |
| --- | --- |
| `scheduled`, `peakQueueMs` | Successful schedules and maximum queued playback time observed after scheduling |
| `dropped` | Sum of `overflow`, `sourceLimit`, `invalid` and `scheduleError` at playback admission. Invalid playback input or a scheduling exception ends the lab session. |
| `stale` | Suppressed interrupted response parts or audio unavailable for the current playback context. Detached sessions cannot modify a new session's counters. |
| `interrupts`, `interruptChunks` | Distinct interruption signals and playback sources cancelled by them |
| `stopChunks`, `recoveryChunks` | Scheduled sources cancelled by teardown or recovery. Already elapsed sources are excluded. |
| `micSkipped` | Microphone frames rejected by the engine at send time. Frames dropped earlier inside the worklet are outside this count. |

A scheduled source can be partially played before cancellation. Cancellation counts do not measure lost duration. The simulated peer retains a marker across turns on one connection and resets it on a new one. These tests establish client continuity only. Real interruption timing, recall, sound quality and behavior under simultaneous camera load remain unverified. No camera path was enabled.

### Manual offline acceptance, 2026-12-18

The evaluator heard the synthetic notes and reported 37 scheduled and zero dropped on the burst run. They tested manual interruption, confirmed a clear phone rear-camera viewfinder and completed the Studio microphone test. These are operator observations. The temporary preview kept no browser measurement log. No time to audible cutoff, microphone frame count, independent hardware cleanup measurement, simultaneous device result or model recall score was captured. The phone viewfinder ran locally with relay uploads blocked. The temporary preview was stopped and its test fixtures and password removed.

## Approval checklist

1. Obtain specific permission for real token issuance and a single cloud voice evaluation. Keep the existing offline preview separate. Use a private access list and a trusted browser and machine.
2. Verify the operator is an adult professional testing for a professional or business purpose. Check that the client is neither directed toward nor likely to be accessed by minors. A login checkbox cannot establish this. Review [Google's terms](https://ai.google.dev/gemini-api/terms) and [location availability](https://ai.google.dev/gemini-api/docs/available-regions) for both the evaluator and deployment. This free-only test excludes the EEA, UK and Switzerland.
3. Confirm the selected project has no billing attached, is eligible for the chosen Live model, and has capacity in [AI Studio](https://aistudio.google.com/rate-limit). Check [pricing and data use](https://ai.google.dev/gemini-api/docs/pricing). Keep personal, confidential, student and third-party content out of the test. BoardBuddy cannot inspect billing or verify location from a model listing.
4. Only after approval, set the deployment variables below in the private server environment. Keep debug off. Use separate secrets from the student preview. Do not record browser network traces or share logs containing WebSocket URLs.

| Server variable | Required value for a future authorized test |
| --- | --- |
| `BOARDBUDDY_LIVE_EVALUATION` | `1` for the isolated lab, otherwise off |
| `BOARDBUDDY_LIVE_MOCK` | Unset in the lab |
| `BOARDBUDDY_LIVE_APPROVED` | `1` after explicit authorization |
| `BOARDBUDDY_LIVE_REVIEWED` | `private-adult-professional-free-tier` after completing the checks |
| `BOARDBUDDY_LIVE_ORIGIN` | Exact external HTTPS origin, no path or trailing slash |
| `BOARDBUDDY_LIVE_REGION` | Reviewed two-letter uppercase region code |
| `BOARDBUDDY_EVALUATOR_PASSWORD` | Random printable ASCII password of at least 24 characters distinct from the normal password |
| `GEMINI_API_KEY` | Server-only secret for the verified project |
| `BOARDBUDDY_SECRET_KEY`, `BOARDBUDDY_PASSWORD` | Existing Flask security requirements still apply |
| `BOARDBUDDY_LIVE_PRIMARY`, `BOARDBUDDY_LIVE_FALLBACK` | Defaults are `gemini-4-live` and `gemini-3.1-flash-live-preview`. Either slot can instead use `gemini-3.8-live` after separate review. The slots must differ. |
| `BOARDBUDDY_LIVE_CHOICE` | Leave unset for primary. Set to `fallback` only in a separately authorized process after a fresh eligibility check. |
| `BOARDBUDDY_HOST`, `BOARDBUDDY_PORT` | For Codespaces use `127.0.0.1` and `5081`. Keep forwarding private and use the external HTTPS URL. |

## Codespaces handoff

Use `BOARDBUDDY_LIVE_CODESPACES=1` only in this private loopback deployment and preserve `CODESPACE_NAME`. Set the exact origin to `https://<codespace-name>-5081.app.github.dev`. The tunnel rewrites a matching Origin to `http://localhost:5081`. The opt-in check requires that value alongside the loopback peer and host, matching external forwarded host, HTTPS protocol, same-origin fetch metadata and exact external /monitor referrer. These headers never change Flask’s global proxy trust. Other deployments require an exact external Origin. A browser stripping the referrer will fail closed.

For Codespaces, prefer the reusable launcher below; it creates fresh credentials, validates the exact origin and enforces Private port visibility. For a manually managed run, stop preflight first, use the table settings below, verify both actual locations, and run `/tmp/boardbuddy-venv/bin/python app.py` in one terminal with debug and reloading off. Open the forwarded URL plus `/monitor` in a separate visible browser tab and use headphones in a quiet room.

### Reusable Codespaces launcher

From the repository root, run `bash scripts/start-demo.sh live` for a fresh, explicitly authorized Gemini 4 Live audiovisual attempt. The launcher automatically reads the reviewed `BOARDBUDDY_LIVE_REGION` and existing `GEMINI_API_KEY` Codespaces secrets. Before starting, it presents one preparation checklist and accepts one confirmation covering eligibility, both locations, billing, free-tier quota, data use and the single-attempt limit. It does not contact Gemini during preparation or startup. The live Studio starts ready in Discover with no experiment or parts selected; it does not enable household mode or consume Gemini quota until the evaluator grants compact media consent and presses Start. Start begins the 120-second session limit.

Live mode creates a random 256-bit login ticket, stores only its hash server-side, and prints a private HTTPS Studio link with the ticket in the URL fragment. The fragment is stripped from browser history before redemption; a CSRF-protected same-origin POST redeems the ticket once, with a five-minute expiry. It creates the same authenticated evaluator session as password login. Passwordless login is enabled only in this launcher mode; manual Live and public Render login remain unchanged. The launcher creates fresh temporary Flask/evaluator credentials, binds only to `127.0.0.1:5081`, and sets then verifies the forwarded port as Private. It never prints the API key. Browser consent, QR pairing and the separate Start action remain required.

Use `bash scripts/start-demo.sh preflight` only for the no-key UI and admission check. The preflight evaluator password remains in the printed local credential file (mode 0600); it is deleted on exit. In Live mode, open the printed one-use link directly; it expires five minutes after server startup and is consumed on first successful redemption. The isolated server shuts down after its one-use/120-second evaluation lifecycle or 30 minutes without a start. Press Ctrl+C in the launcher terminal to stop it sooner. Confirm the phone camera and Studio are stopped before exiting. Do not rerun Live mode after a failed or completed attempt without fresh approval.

## First conversation

For the Codespaces launcher, open the printed one-use Studio link; manually managed deployments retain evaluator-password sign-in. Confirm the primary model, review the compact disclosure and grant media consent separately. QR-pair the phone for the audiovisual launcher. Press Start only when ready; the session timer begins on that action. Ask a short conceptual electronics question, interrupt playback, then press Stop. Check that microphone capture ends and no reconnect follows. Stop on a quota or authorization error. A manual fallback requires a new explicit authorization. End the private process and remove activation settings after testing.

The application requests a single-use ephemeral credential with a 30-second start window and 120-second expiry, constrained to the selected setup. Only microphone PCM enters the audio transport. The browser keeps the token and resumption handle in memory. Stop closes capture, playback and the socket locally. Flask cannot remotely revoke a credential already delivered to the browser, enforce input modality on a modified client or guarantee immediate remote logout. The dedicated app.py server closes after a failed Start, Stop, logout of an active evaluator, expiry or 30 minutes without a start. Even a rejection before reservation disarms an unused real process. Wait at least two minutes from the attempt and obtain fresh authorization before launching another evaluation. Process restarts reset this in-memory guard. A trusted evaluator and restricted deployment are essential.

The UI measures socket start to setup acknowledgement, first sent PCM to first inbound audio (including speech and silence), and local interruption processing. These timings do not measure end-of-utterance latency or audible speaker cutoff. One same-model resumption may follow a GoAway or abnormal disconnect if a valid handle exists. Audio during recovery is dropped. No automatic model switch occurs.

## Single conversation without reconnection

Set `BOARDBUDDY_LIVE_NO_RESUME=1` and leave the approved choice at primary for the single Gemini 4 Live evaluation. Omitting session resumption from both the grant and client setup prevents the transport from retrying even if it receives a handle. The browser sends numeric timing measurements and fixed cleanup status fields in the authenticated Stop request. The interface displays these measurements locally. Missing measurements mean unobserved events. A local cleanup request cannot establish remote termination.

The optional Stop summary includes only bounded numeric metrics, fixed end categories and cleanup flags. Estimated reply timing uses the last above-threshold microphone frame before the first above-threshold scheduled reply, plus queued and reported output latency. Estimated barge-in measures detected microphone activity during playback to local cancellation. Noise, echo, pauses and output hardware affect these estimates. Scheduled and dropped chunks do not establish audible quality. Verify sound and recall by listening. No samples or transcripts are saved by the lab.

## Phase 3B.1 offline phone and media acceptance, 2026-12-23

The operator accepted the phone connection and media transport milestone after testing on a physical phone and laptop in the private offline preview. All five checks passed.

- Scanning the QR paired the phone without another BoardBuddy password prompt.
- The preview looked continuous, like a video call.
- The operator noticed no camera delay.
- The laptop microphone and phone video worked simultaneously.
- Disconnecting stopped camera sharing.

These are qualitative observations. No measured frame rate or latency was reported. The test used no Gemini inference and grants no authorization for cloud media or live evaluation.

## December 24 authentication and media acceptance

The initial phone failures reached Flask after QR redemption. A delayed resource request with the retired session cookie reproduced the missing-camera-session 401 in a regression test. The server now leaves unmodified empty sessions alone. The phone verifies the rotated camera-only role before requesting capture and continues heartbeat checks. The original failing browser request could not be identified from historical logs.

The subsequent physical retest recorded two QR redemptions, two successful WebRTC answers and zero 401 responses. A delayed request with a retired or unknown session produced no cookie mutation. The next presence check succeeded. The second connection lasted 58 seconds from answer to Studio close. Both closures were followed by phone poll and cleanup 403 responses with valid credentials. The operator demonstrated stable video, reconnection, local microphone activation and camera sampling. These observations apply to the tested devices and network.

## December 24 completed household evaluation

The operator confirmed free-tier verification and disabled billing before the trial. The private Gemini 4 Live household run was limited to one attempt, 120 seconds including setup, and at most one sampled frame per second. No resumption or fallback was enabled. The operator reported excellent voice quality and natural interaction. The available sanitized events show a successful authorization, provider HTTP 200 and repeated HTTP 200 session checks. The retained excerpt has no final Stop summary. The camera delivery count, final audio totals, drop and error counts, interruption timing and exact session duration are unavailable. Do not infer zero errors or successful visual understanding from voice quality. Signaling and session checks do not prove that Google processed an individual frame. The private process exited with status 0, its temporary password disappeared and port 5081 closed. This authorization is spent.

## Native transcription for a future authorized test

Implemented after the physical voice trial and tested offline only. Physical transcription accuracy, interruption handling, and voice quality with captions require a new authorized run. Real inference remains disabled. All temporary preview servers and the lab are stopped.

Only the Gemini 4 Live private lab requests native input and output transcription in the constrained setup. The audio modality, activity detection, playback, interruption, consent and time limits stay unchanged. There is no separate transcription request. Speech and captions are still subject to the provider's data handling. BoardBuddy receives transcript events in the browser only. No Flask endpoint, server log or browser storage receives the transcript from the application.

After a separately authorized conversation, keep the tab open and choose **Copy conversation** before leaving. This copies the visible speaker labels and text, including partial or interrupted labels. Clipboard contents may persist outside BoardBuddy. Review the text for recognition errors and sensitive information before sharing. No sharing is automatic. Stop keeps the conversation available in the current tab. Leaving or signing out clears it. The prior conversation cannot be reconstructed.

Future multimodal Stop summaries on the page show counts of sent frames, sent microphone chunks, scheduled replies and dropped chunks. These are local transport and playback measurements, not remote acknowledgments. No transcript content is included. Only simulated provider events have been tested with these changes.

## December 25 silent audio-only attempt · authorization spent

The evaluator heard no voice. The sanitized Stop reported nine scheduled chunks, 1209 ms peak queue, 9907 ms from first sent PCM to first reply audio, an estimated reply timing of 5298 ms and ended microphone tracks. The reply estimate requires at least one scheduled chunk above the activity threshold. No drop, scheduling error or provider interruption count appeared. Stop succeeded and the process exited. The summary did not retain output device, browser mute, context transitions or completed source counts. Do not infer physical playback.

In offline Studio at /monitor, use Test speaker and Compare at 24 kHz in the same browser and on the same output device. Each click generates three 600 Hz beeps locally through nine synthetic 24 kHz mono PCM16 packets. The first context requests 48 kHz as in Live. The second requests 24 kHz as in Relay. Neither opens a microphone, so this does not test route changes during capture. Record only audibility, actual rate, context state, scheduled and ended counts and peak. A nonzero parallel analyser peak establishes browser signal upstream of the device. If silent, check site and tab mute, system mixer and selected audio output one at a time, repeating the offline check after each change. No provider authorization is needed.

### Integrated offline follow-up

The evaluator heard three beeps at each rate with capture disabled. This verifies standalone playback on that device. The failed Live session used one context for microphone capture and output, different input signal levels and network arrival timing. The available diagnostics do not establish which difference caused the silence.

Use a fresh offline Studio tab. Pair via Connect phone and the one-use QR on trusted Wi-Fi. Match the code suffix. Choose Start rear camera and Share with laptop. Leave JPEG fallback off for continuous WebRTC. In Developer diagnostics allow microphone input, start the local test and opt in to Phone frames. Check both counters advance. While speaking and moving the phone, press Test speaker and verify the result says Microphone context. This sends synthetic replies through the running mock engine into the same 48 kHz context as capture. Compare at 24 kHz keeps microphone capture active and opens a separate playback context. Mute mid-test, unmute, test again, interrupt and check video continuity. Stop and verify both device indicators clear. Do not record the room, device names or participants.

If only the shared context fails, investigate the capture graph and its output route. If both fail only during capture, check device routing during microphone use. If both pass, the remote reply level, timing and session-specific cancellation remain open. No physical outcome authorizes cloud requests.

At this stage the combined evaluation was still gated on physical offline acceptance, the project guide's audio-only restriction and separate explicit approval for a one-use token, microphone and sampled phone images. No real session is armed. The proposed maximum is 120 seconds, primary only, no resumption, fallback or retries. Confirm private professional eligibility, billing and quota again and require independent revocable media consent. Keep continuous WebRTC preview local. Stop on failure.
