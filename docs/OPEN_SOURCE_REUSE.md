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
