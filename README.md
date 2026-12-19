# agent-eval-gate

An **eval-first AI agent benchmarking harness and CI quality gate** in TypeScript that evaluates a tool-augmented agent against a **no-tool baseline**, tracking **task success**, **score variance (`stdDev`)**, **p50/p95 latency**, and **token/dollar cost**.

## Why Eval-First?

Shipping AI integrations without automated quality gates leads to silent prompt regressions, flaky tool calls, and runaway token costs. `agent-eval-gate` turns Automated QA and AI Integration SOPs into verifiable CI checks:

- **No-Tool Baseline vs. Tool-Augmented Agent**: Measures exact pass-rate lift over a raw LLM baseline across multi-trial runs.
- **Variance & Reliability Tracking**: Runs `N` trials per case (`--trials 3`) and computes `stdDev` so flaky behavior is caught before merging.
- **Latency & Cost Budgets**: Enforces `p95` latency and mean USD cost thresholds in `config/quality-gate.json`.
- **GitHub Actions Quality Gate**: [`.github/workflows/eval-gate.yml`](.github/workflows/eval-gate.yml) fails PRs on regressions and publishes a Markdown comparison table to `$GITHUB_STEP_SUMMARY`.
- **Optional Braintrust Integration**: Logs experiment trials, scores, latency, and cost to Braintrust when `BRAINTRUST_API_KEY` is set.

## Architecture

```mermaid
flowchart LR
  Dataset["datasets/core-agent-benchmark.json"] --> Runner["src/eval/runner.ts"]
  Baseline["NoToolBaselineAgent"] --> Runner
  Candidate["ToolAugmentedAgent + Tools"] --> Runner
  Runner --> Metrics["src/eval/metrics.ts (passRate, stdDev, p95, cost)"]
  Metrics --> Gate["config/quality-gate.json (CI Exit 0/1)"]
  Metrics --> MD["GitHub Step Summary / JSON Report"]
  Metrics --> BT["Optional Braintrust Experiment Log"]
```

## Quickstart

```bash
npm install
npm run check      # TypeScript typecheck + Vitest unit tests + tsup build
npm run eval:gate  # Run 8 cases × 3 trials for baseline & candidate + enforce CI gate
```

### Example CLI Output

Running `npm run eval:gate` produces a Markdown report comparing both runners across pass rate, `stdDev`, `p50`/`p95` latency, mean cost, and tool calls per trial, and exits non-zero if any threshold in [`config/quality-gate.json`](config/quality-gate.json) is violated.

## Project Structure

- [`src/eval/runner.ts`](src/eval/runner.ts) — Multi-trial benchmark orchestrator
- [`src/eval/metrics.ts`](src/eval/metrics.ts) — Pass rate, `stdDev`, `p50`/`p95`, cost estimation, and quality gate checks
- [`src/eval/reporters.ts`](src/eval/reporters.ts) — Markdown & GitHub Step Summary formatter
- [`src/eval/braintrust.ts`](src/eval/braintrust.ts) — Zero-dependency Braintrust REST API logger
- [`src/agents/runners.ts`](src/agents/runners.ts) — `NoToolBaselineAgent` and `ToolAugmentedAgent`
- [`datasets/core-agent-benchmark.json`](datasets/core-agent-benchmark.json) — 8 multi-category eval cases
- [`.github/workflows/eval-gate.yml`](.github/workflows/eval-gate.yml) — Automated CI quality gate workflow

## License

[MIT](LICENSE)
