# Restricted Gemini Live evaluation

The default application and the offline mock cannot provision Live credentials. The real evaluation requires a separate private HTTPS deployment with a single Flask process and a dedicated evaluator password. Its only application pages are login and the audio lab at `/monitor`. It does not serve the student workspace, image consent, relay or camera endpoints.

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

## First conversation

Sign in with the evaluator password. Confirm the camera is off and the primary model is selected. Read both disclosures and opt in explicitly. Start requests a restricted provider grant before the browser microphone prompt. Ask a short conceptual electronics question, interrupt playback, then press Stop. Check that microphone capture ends and no reconnect follows. Stop on a quota or authorization error. A manual fallback requires a new explicit authorization. End the private process and remove activation settings after testing.

The application requests a single-use ephemeral credential with a 30-second start window and 120-second expiry, constrained to the selected setup. Only microphone PCM enters the audio transport. The browser keeps the token and resumption handle in memory. Stop closes capture, playback and the socket locally. Flask cannot remotely revoke a credential already delivered to the browser, enforce input modality on a modified client or guarantee immediate remote logout. The single-process slot stays reserved for two minutes even after Stop. Do not restart the process to bypass the reservation. A trusted evaluator and restricted deployment are essential.

The UI measures socket start to setup acknowledgement, first sent PCM to first inbound audio (including speech and silence), and local interruption processing. These timings do not measure end-of-utterance latency or audible speaker cutoff. One same-model resumption may follow a GoAway or abnormal disconnect if a valid handle exists. Audio during recovery is dropped. No automatic model switch occurs.
