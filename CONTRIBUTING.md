# Contributing to agent-eval-gate

1. Add new benchmark cases to `datasets/` following `EvalCaseSchema` in `src/types.ts`.
2. Add or refine agent runners in `src/agents/` implementing `AgentRunner`.
3. Add unit tests in `tests/` and verify `npm run check && npm run eval:gate` passes before opening a PR.
