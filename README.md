# Collaborative workspace

A shared text editor built one independently testable feature at a time. This repository starts with the deployment foundation. See [the architecture decision](infra/architecture.md) for the stack and its trade-offs.

## Delivery rule

Each feature must pass local tests, GitHub Actions, a private deployment and a smoke test against the deployed revision before work moves on. Never use real documents or passwords for this name-only demo.

## Roadmap

1. Display-name sign-in, session recovery and sign-out.
2. Private documents and server-authorized sharing.
3. Concurrent editing and presence, then offline recovery.
4. Anchored threads, per-user undo, Markdown export and version recovery.

## AI assistance

OpenAI ChatGPT and Codex helped analyze the screen guide, identify edge cases, compare synchronization approaches and draft the infrastructure and test plan. This made the distinction between durable state, presence and permissions explicit. Update this disclosure as the work evolves.
