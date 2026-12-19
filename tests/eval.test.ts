import { describe, expect, it, vi } from 'vitest';
import { NoToolBaselineAgent, ToolAugmentedAgent } from '../src/agents/runners.js';
import { logReportToBraintrust } from '../src/eval/braintrust.js';
import {
  evaluateQualityGate,
  percentile,
  scoreAnswer,
  stdDev,
} from '../src/eval/metrics.js';
import { formatMarkdownReport } from '../src/eval/reporters.js';
import { runBenchmark } from '../src/eval/runner.js';
import type { EvalCase, QualityGateThresholds } from '../src/types.js';

const SAMPLE_DATASET: EvalCase[] = [
  {
    id: 'math-1',
    category: 'arithmetic',
    prompt: 'Compute [expr: 12 * 4]',
    expected: '48',
    matchMode: 'numeric',
    requiresTools: true,
  },
  {
    id: 'schema-1',
    category: 'schema_lookup',
    prompt: 'Inspect [table: documents]',
    expected: 'documents_embedding_hnsw_idx',
    matchMode: 'contains',
    requiresTools: true,
  },
  {
    id: 'runbook-1',
    category: 'runbook',
    prompt: 'Remediate [keyword: 429]',
    expected: 'exponential backoff with jitter',
    matchMode: 'contains',
    requiresTools: true,
  },
];

const STRICT_GATE: QualityGateThresholds = {
  minPassRate: 0.95,
  maxScoreStdDev: 0.1,
  maxP95LatencyMs: 250,
  maxMeanCostUsd: 0.001,
  minPassRateLiftOverBaseline: 0.4,
};

describe('metrics', () => {
  it('computes stdDev and percentiles accurately', () => {
    expect(stdDev([1, 1, 1])).toBe(0);
    expect(stdDev([0, 1])).toBeCloseTo(0.5);
    expect(percentile([10, 20, 30, 40, 100], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 100], 95)).toBe(100);
  });

  it('scores exact, contains, and numeric answers', () => {
    expect(
      scoreAnswer(
        { id: '1', category: 'json_validation', prompt: '', expected: 'VALID_JSON', matchMode: 'exact', requiresTools: true },
        'valid_json ',
      ).passed,
    ).toBe(true);

    expect(
      scoreAnswer(
        { id: '2', category: 'arithmetic', prompt: '', expected: '21.6', matchMode: 'numeric', requiresTools: true },
        'The SLA budget is 21.6',
      ).passed,
    ).toBe(true);
  });
});

describe('runBenchmark & quality gate', () => {
  it('demonstrates tool-augmented agent beating no-tool baseline and passing CI gate', async () => {
    const report = await runBenchmark({
      dataset: SAMPLE_DATASET,
      baseline: new NoToolBaselineAgent(),
      candidate: new ToolAugmentedAgent(),
      trialsPerCase: 3,
      gateThresholds: STRICT_GATE,
    });

    expect(report.candidate.aggregate.passRate).toBe(1);
    expect(report.candidate.aggregate.scoreStdDev).toBe(0);
    expect(report.baseline.aggregate.passRate).toBeLessThan(0.5);
    expect(report.delta.passRateLift).toBeGreaterThan(0.5);
    expect(report.gateCheck?.passed).toBe(true);

    const md = formatMarkdownReport(report);
    expect(md).toContain('# Agent Eval Quality Gate: PASS');
    expect(md).toContain('No-Tool Baseline');
    expect(md).toContain('Tool-Augmented Agent');
  });

  it('catches regressions when pass rate, variance, latency, or cost violate thresholds', async () => {
    const report = await runBenchmark({
      dataset: SAMPLE_DATASET,
      baseline: new NoToolBaselineAgent(),
      candidate: new ToolAugmentedAgent(),
      trialsPerCase: 2,
    });

    const impossibleGate: QualityGateThresholds = {
      minPassRate: 1,
      maxScoreStdDev: 0,
      maxP95LatencyMs: 5,
      maxMeanCostUsd: 0.000001,
      minPassRateLiftOverBaseline: 0.99,
    };

    const gate = evaluateQualityGate(report.candidate, report.baseline, impossibleGate);
    expect(gate.passed).toBe(false);
    expect(gate.violations.map((v) => v.metric)).toEqual([
      'maxP95LatencyMs',
      'maxMeanCostUsd',
      'minPassRateLiftOverBaseline',
    ]);
  });
});

describe('Braintrust reporter', () => {
  it('skips cleanly when BRAINTRUST_API_KEY is unset and posts when provided', async () => {
    const report = await runBenchmark({
      dataset: SAMPLE_DATASET.slice(0, 1),
      baseline: new NoToolBaselineAgent(),
      candidate: new ToolAugmentedAgent(),
      trialsPerCase: 1,
    });

    const skipped = await logReportToBraintrust(report, { apiKey: '' });
    expect(skipped.sent).toBe(false);

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'proj-1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'exp-1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ row_ids: ['1'] }), { status: 200 }));

    const sent = await logReportToBraintrust(report, {
      apiKey: 'bt-test-key',
      fetchImpl: mockFetch,
    });
    expect(sent.sent).toBe(true);
    expect(sent.experimentId).toBe('exp-1');
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });
});
