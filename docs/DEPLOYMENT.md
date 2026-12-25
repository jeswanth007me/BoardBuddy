# BoardBuddy HTTPS release

The [Render blueprint](../render.yaml) prepares one free Python web service on `feature/documentary-mvp`. No service has been created. The public URL serves a password-free landing page at `/`. Sign-in protects Studio at `/monitor`, the workbench, camera, inventory and AI routes. The public service has inference disabled, including after normal sign-in.

## Shortest deployment after approval

1. Get explicit approval for the specific commit and target. Check the workspace's [free allowances](https://render.com/docs/free), included builds and bandwidth. Use a free workspace with no payment method, paid resources or add-ons. Stop if charges are possible.
2. In Render, create a Blueprint from the GitHub repository. Select `feature/documentary-mvp`, path `render.yaml`. Check that the branch tip is the approved revision and the preview creates only one free service. Keep automatic service deploys and Blueprint auto-sync off. Applying the blueprint initiates the first deployment.
3. Set two independent, random dashboard secrets, `BOARDBUDDY_SECRET_KEY` (at least 32 characters) and `BOARDBUDDY_PASSWORD` (at least 16). Leave all provider keys, demo approvals, Live, mock, evaluator and offline-media flags absent. Apply and verify the assigned HTTPS URL before sharing.

The [blueprint fields](https://render.com/docs/blueprint-spec) select Python, the free plan and manual deployment. Render supplies PORT. Gunicorn runs one worker and eight threads. Do not scale horizontally. Sessions, relay state, inventory, invitations and throttles are process-local. Use one trusted operator per instance. Restart or free-tier spin-down loses state. Keep debug and request-body logging off. Avoid storing sensitive data, credentials or invitation URLs in logs.

## Public verification and rollback

- GET / returns 200 and shows the landing page in a private browser window. /monitor redirects to login and anonymous APIs reject requests.
- Check secure HttpOnly cookies, CSRF rejection, sign-in, logout and the protected camera page. Health must show disabled chat and image inference with automatic analysis off. No model requests are required.
- `BOARDBUDDY_HOSTED=1` and `BOARDBUDDY_AI_PROVIDER=gemini` select the hosted adapter and manual image workflow. They grant no inference permission. Hosted startup rejects local provider configuration and Live or mock modes. Development outside hosted mode still defaults to Ollama.
- On failure, suspend the service. Record the last verified revision. Get separate approval before redeploying or rolling back. There is no earlier verified Render release on first deployment.

## Separately authorized demonstration only

Never enable cloud access on the public landing service. A separate, restricted, single-operator process is required. Keep it inaccessible to students, minors and unverified users. The password and checkbox complement operator verification. Follow [Google's terms](https://ai.google.dev/gemini-api/terms), check both [locations](https://ai.google.dev/gemini-api/docs/available-regions), confirm professional use, and verify [free model pricing](https://ai.google.dev/gemini-api/docs/pricing), available quota and billing disabled on the actual project. Never enable a paid fallback. No external account conditions can be verified from the API key alone.

Use a fresh process with the same hosted settings and independent secrets. Only after explicit approval for the intended operation, configure these server-side values privately.

| Setting | Requirement |
|---|---|
| `BOARDBUDDY_DEMO_APPROVED` | `private-adult-professional-free-tier` after all checks |
| `BOARDBUDDY_DEMO_REGION` and `BOARDBUDDY_DEMO_HOST_REGION` | Verified uppercase country codes for evaluator and host, each in the app's restricted region list |
| `BOARDBUDDY_EVALUATOR_PASSWORD` | Separate random printable ASCII password of at least 24 characters |
| `GEMINI_API_KEY` | Server secret for the verified free project only |
| `BOARDBUDDY_CHAT_APPROVED` | `manual-gemini` for explicitly approved text chat only. Otherwise omit. Chat shares questions, inventory and lesson context. |
| `BOARDBUDDY_TEACHER_VISION_APPROVED` | `manual-gemini` for explicitly approved teacher photos only. Otherwise omit. Each image needs its own consent. |

The existing Gemini REST adapter defaults to `gemini-3.5-flash-lite`. Do not switch models automatically. With the demo gate configured, only the evaluator password plus explicit consent establishes a demo session. An ordinary session cannot gain access by sending provider fields. Missing permissions deny inference. Shut down the process and remove its secrets and switches after the demonstration.

[Image acceptance](IMAGE_ACCEPTANCE.md) is a separate test. [Gemini Live](LIVE_EVALUATION.md) uses its own isolated private HTTPS process. The public blueprint does not provision Live, sampled video or a token issuer. No previous trial authorizes a new request.
