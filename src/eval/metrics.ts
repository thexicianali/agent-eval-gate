import type {
  AggregateStats,
  EvalCase,
  GateCheckResult,
  GateViolation,
  QualityGateThresholds,
  RunnerEvaluation,
  TrialResult,
} from '../types.js';

export const DEFAULT_MODEL_PRICING_PER_1M = {
  inputUsd: 0.15,
  outputUsd: 0.6,
};

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/**
 * Sample/population standard deviation of a numeric series.
 */
export function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Computes the p-th percentile (0-100) using nearest-rank interpolation.
 */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  const idx = Math.max(0, Math.min(sorted.length - 1, rank));
  return sorted[idx]!;
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  pricing = DEFAULT_MODEL_PRICING_PER_1M,
): number {
  return (
    (inputTokens / 1_000_000) * pricing.inputUsd +
    (outputTokens / 1_000_000) * pricing.outputUsd
  );
}

/**
 * Scores an agent answer against an EvalCase's expected output.
 */
export function scoreAnswer(evalCase: EvalCase, answer: string): { passed: boolean; score: number } {
  const normalizedActual = answer.trim().toLowerCase();
  const normalizedExpected = evalCase.expected.trim().toLowerCase();

  if (evalCase.matchMode === 'exact') {
    const passed = normalizedActual === normalizedExpected;
    return { passed, score: passed ? 1 : 0 };
  }

  if (evalCase.matchMode === 'numeric') {
    const expectedNum = Number(evalCase.expected);
    const matches = answer.match(/-?\d+(\.\d+)?/g);
    const lastNum = matches ? Number(matches[matches.length - 1]) : Number.NaN;
    const passed = Number.isFinite(expectedNum) && Math.abs(lastNum - expectedNum) < 1e-4;
    return { passed, score: passed ? 1 : 0 };
  }

  const passed = normalizedActual.includes(normalizedExpected);
  return { passed, score: passed ? 1 : 0 };
}

export function summarizeTrials(trials: TrialResult[]): AggregateStats {
  const scores = trials.map((t) => t.score);
  const latencies = trials.map((t) => t.latencyMs);
  const costs = trials.map((t) => t.costUsd);
  const passedTrials = trials.filter((t) => t.passed).length;

  return {
    totalTrials: trials.length,
    passedTrials,
    passRate: trials.length === 0 ? 0 : passedTrials / trials.length,
    meanScore: mean(scores),
    scoreStdDev: stdDev(scores),
    p50LatencyMs: percentile(latencies, 50),
    p95LatencyMs: percentile(latencies, 95),
    meanCostUsd: mean(costs),
    totalCostUsd: costs.reduce((s, c) => s + c, 0),
    avgToolCalls: mean(trials.map((t) => t.toolCalls.length)),
  };
}

/**
 * Evaluates a candidate agent against CI quality gate thresholds and the no-tool baseline.
 */
export function evaluateQualityGate(
  candidate: RunnerEvaluation,
  baseline: RunnerEvaluation,
  thresholds: QualityGateThresholds,
): GateCheckResult {
  const violations: GateViolation[] = [];
  const agg = candidate.aggregate;
  const passRateLift = agg.passRate - baseline.aggregate.passRate;

  if (agg.passRate < thresholds.minPassRate) {
    violations.push({
      metric: 'minPassRate',
      actual: agg.passRate,
      threshold: thresholds.minPassRate,
      message: `Candidate pass rate ${(agg.passRate * 100).toFixed(1)}% is below threshold ${(thresholds.minPassRate * 100).toFixed(1)}%.`,
    });
  }

  if (agg.scoreStdDev > thresholds.maxScoreStdDev) {
    violations.push({
      metric: 'maxScoreStdDev',
      actual: agg.scoreStdDev,
      threshold: thresholds.maxScoreStdDev,
      message: `Score variance (stdDev=${agg.scoreStdDev.toFixed(3)}) exceeds max ${thresholds.maxScoreStdDev.toFixed(3)}.`,
    });
  }

  if (agg.p95LatencyMs > thresholds.maxP95LatencyMs) {
    violations.push({
      metric: 'maxP95LatencyMs',
      actual: agg.p95LatencyMs,
      threshold: thresholds.maxP95LatencyMs,
      message: `p95 latency (${agg.p95LatencyMs.toFixed(1)}ms) exceeds max ${thresholds.maxP95LatencyMs.toFixed(1)}ms.`,
    });
  }

  if (agg.meanCostUsd > thresholds.maxMeanCostUsd) {
    violations.push({
      metric: 'maxMeanCostUsd',
      actual: agg.meanCostUsd,
      threshold: thresholds.maxMeanCostUsd,
      message: `Mean cost ($${agg.meanCostUsd.toFixed(6)}) exceeds max $${thresholds.maxMeanCostUsd.toFixed(6)}.`,
    });
  }

  if (passRateLift < thresholds.minPassRateLiftOverBaseline) {
    violations.push({
      metric: 'minPassRateLiftOverBaseline',
      actual: passRateLift,
      threshold: thresholds.minPassRateLiftOverBaseline,
      message: `Pass rate lift over baseline (${(passRateLift * 100).toFixed(1)}%) is below required ${(thresholds.minPassRateLiftOverBaseline * 100).toFixed(1)}%.`,
    });
  }

  return {
    passed: violations.length === 0,
    thresholds,
    violations,
  };
}
