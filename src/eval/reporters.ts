import type { BenchmarkReport } from '../types.js';

function pct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}

function usd(val: number): string {
  return `$${val.toFixed(6)}`;
}

/**
 * Formats a BenchmarkReport as a Markdown summary suitable for GitHub Actions Job Summaries or PR comments.
 */
export function formatMarkdownReport(report: BenchmarkReport): string {
  const b = report.baseline.aggregate;
  const c = report.candidate.aggregate;
  const gateIcon = report.gateCheck ? (report.gateCheck.passed ? 'PASS' : 'FAIL') : 'N/A';

  const lines: string[] = [
    `# Agent Eval Quality Gate: ${gateIcon}`,
    '',
    `- **Dataset**: ${report.datasetSize} cases × ${report.trialsPerCase} trials (${c.totalTrials} total trials per runner)`,
    `- **Generated**: ${report.generatedAt}`,
    '',
    '## Baseline vs. Tool-Augmented Agent',
    '',
    '| Metric | No-Tool Baseline | Tool-Augmented Agent | Delta |',
    '| :--- | ---: | ---: | ---: |',
    `| Pass Rate | ${pct(b.passRate)} | ${pct(c.passRate)} | +${pct(report.delta.passRateLift)} |`,
    `| Score Variance (stdDev) | ${b.scoreStdDev.toFixed(3)} | ${c.scoreStdDev.toFixed(3)} | ${(c.scoreStdDev - b.scoreStdDev).toFixed(3)} |`,
    `| p50 Latency | ${b.p50LatencyMs.toFixed(1)} ms | ${c.p50LatencyMs.toFixed(1)} ms | ${(c.p50LatencyMs - b.p50LatencyMs).toFixed(1)} ms |`,
    `| p95 Latency | ${b.p95LatencyMs.toFixed(1)} ms | ${c.p95LatencyMs.toFixed(1)} ms | ${report.delta.p95LatencyDeltaMs.toFixed(1)} ms |`,
    `| Mean Cost / Trial | ${usd(b.meanCostUsd)} | ${usd(c.meanCostUsd)} | ${usd(report.delta.meanCostDeltaUsd)} |`,
    `| Avg Tool Calls / Trial | ${b.avgToolCalls.toFixed(2)} | ${c.avgToolCalls.toFixed(2)} | +${(c.avgToolCalls - b.avgToolCalls).toFixed(2)} |`,
    '',
    '## Per-Case Breakdown (Candidate)',
    '',
    '| Case ID | Category | Pass Rate | stdDev | p95 Latency | Mean Cost |',
    '| :--- | :--- | ---: | ---: | ---: | ---: |',
    ...report.candidate.byCase.map(
      (cs) =>
        `| \`${cs.caseId}\` | ${cs.category} | ${pct(cs.passRate)} | ${cs.scoreStdDev.toFixed(3)} | ${cs.p95LatencyMs.toFixed(1)} ms | ${usd(cs.meanCostUsd)} |`,
    ),
  ];

  if (report.gateCheck) {
    lines.push('', '## CI Quality Gate Checks', '');
    if (report.gateCheck.passed) {
      lines.push('All quality gate thresholds passed.');
    } else {
      for (const v of report.gateCheck.violations) {
        lines.push(`- **FAILED (${v.metric})**: ${v.message}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}
