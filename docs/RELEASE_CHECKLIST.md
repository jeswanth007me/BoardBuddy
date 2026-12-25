# BoardBuddy MVP release checklist

Branch `feature/documentary-mvp` · Base `b509f22`

    feat(mvp): freeze BoardBuddy multimodal Studio and prepare deployment

## Release evidence

- The evaluator reported all eight offline checks and the combined private Live trial passed before the UI simplification. The trial process exited and removed the password. The final Stop summary was absent. All trial approvals are spent.
- Offline Chromium checked the rendered audio-only and combined preflight dialogs at 1366 × 768 and 390 × 844 with network disabled and a simulated Start response. Checks covered neutral entry, consent and media toggles, closing, revocation, submission and reset. No real media or Gemini calls were used.
- The hosted WSGI smoke check used the blueprint environment, generated test secrets and a blocked network transport. Public landing, login, protected Studio, secure cookies, disabled AI endpoints and logout passed.
- Release regressions cover Python, browser JavaScript, mocked provider calls, CSRF, exact image grants and demo isolation. Some Python upload tests emit non-fatal file-handle ResourceWarnings.
- Commit and push are authorized only for the feature branch. Keep main unchanged. No public deployment is authorized.

## Outstanding operator gates

- [ ] Separately authorize and run [one image test](IMAGE_ACCEPTANCE.md) before claiming physical image recognition acceptance.
- [ ] Approve the exact release revision and free target, check remaining free allowances and supply the two dashboard secrets.
- [ ] Follow [deployment and rollback](DEPLOYMENT.md). Verify the actual HTTPS service and sign-in boundaries before sharing. Public inference stays disabled.
- [ ] Keep any future cloud demo isolated and obtain fresh authorization. Do not enable Gemini for a student audience.
