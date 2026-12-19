import type {
  AgentRunner,
  BenchmarkReport,
  CaseSummary,
  EvalCase,
  QualityGateThresholds,
  RunnerEvaluation,
  TrialResult,
} from '../types.js';
import {
  estimateCostUsd,
  evaluateQualityGate,
  scoreAnswer,
  summarizeTrials,
} from './metrics.js';

export interface RunBenchmarkOptions {
  dataset: EvalCase[];
  baseline: AgentRunner;
  candidate: AgentRunner;
  trialsPerCase?: number;
  gateThresholds?: QualityGateThresholds;
}

async function evaluateRunner(
  runner: AgentRunner,
  dataset: EvalCase[],
  trialsPerCase: number,
): Promise<RunnerEvaluation> {
  const trials: TrialResult[] = [];
  const byCase: CaseSummary[] = [];

  for (const evalCase of dataset) {
    const caseTrials: TrialResult[] = [];

    for (let trialIndex = 0; trialIndex < trialsPerCase; trialIndex++) {
      const started = performance.now();
      try {
        const output = await runner.run(evalCase, trialIndex);
        const measuredMs = output.latencyMs ?? performance.now() - started;
        const { passed, score } = scoreAnswer(evalCase, output.answer);
        const costUsd = estimateCostUsd(output.inputTokens, output.outputTokens);

        const result: TrialResult = {
          caseId: evalCase.id,
          trialIndex,
          passed,
          score,
          latencyMs: Number(measuredMs.toFixed(2)),
          inputTokens: output.inputTokens,
          outputTokens: output.outputTokens,
          costUsd,
          toolCalls: output.toolCalls,
          answer: output.answer,
        };
        caseTrials.push(result);
        trials.push(result);
      } catch (err) {
        const measuredMs = performance.now() - started;
        const result: TrialResult = {
          caseId: evalCase.id,
          trialIndex,
          passed: false,
          score: 0,
          latencyMs: Number(measuredMs.toFixed(2)),
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          toolCalls: [],
          answer: '',
          error: err instanceof Error ? err.message : String(err),
        };
        caseTrials.push(result);
        trials.push(result);
      }
    }

    const caseStats = summarizeTrials(caseTrials);
    byCase.push({
      caseId: evalCase.id,
      category: evalCase.category,
      passRate: caseStats.passRate,
      meanScore: caseStats.meanScore,
      scoreStdDev: caseStats.scoreStdDev,
      p50LatencyMs: caseStats.p50LatencyMs,
      p95LatencyMs: caseStats.p95LatencyMs,
      meanCostUsd: caseStats.meanCostUsd,
    });
  }

  return {
    runnerId: runner.id,
    runnerLabel: runner.label,
    usesTools: runner.usesTools,
    aggregate: summarizeTrials(trials),
    byCase,
    trials,
  };
}

/**
 * Runs both the no-tool baseline and tool-augmented candidate across all dataset cases and trials.
 */
export async function runBenchmark(options: RunBenchmarkOptions): Promise<BenchmarkReport> {
  const trialsPerCase = options.trialsPerCase ?? 3;
  const baseline = await evaluateRunner(options.baseline, options.dataset, trialsPerCase);
  const candidate = await evaluateRunner(options.candidate, options.dataset, trialsPerCase);

  const delta = {
    passRateLift: candidate.aggregate.passRate - baseline.aggregate.passRate,
    scoreLift: candidate.aggregate.meanScore - baseline.aggregate.meanScore,
    p95LatencyDeltaMs: candidate.aggregate.p95LatencyMs - baseline.aggregate.p95LatencyMs,
    meanCostDeltaUsd: candidate.aggregate.meanCostUsd - baseline.aggregate.meanCostUsd,
  };

  const gateCheck = options.gateThresholds
    ? evaluateQualityGate(candidate, baseline, options.gateThresholds)
    : undefined;

  return {
    generatedAt: new Date().toISOString(),
    datasetSize: options.dataset.length,
    trialsPerCase,
    baseline,
    candidate,
    delta,
    gateCheck,
  };
}
