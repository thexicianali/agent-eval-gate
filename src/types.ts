import { z } from 'zod';

export const EvalCaseSchema = z.object({
  id: z.string().min(1),
  category: z.enum(['arithmetic', 'schema_lookup', 'json_validation', 'runbook', 'multi_step']),
  prompt: z.string().min(1),
  expected: z.string().min(1),
  matchMode: z.enum(['exact', 'contains', 'numeric']).default('contains'),
  requiresTools: z.boolean().default(true),
});

export type EvalCase = z.infer<typeof EvalCaseSchema>;

export const QualityGateThresholdsSchema = z.object({
  minPassRate: z.number().min(0).max(1),
  maxScoreStdDev: z.number().min(0),
  maxP95LatencyMs: z.number().positive(),
  maxMeanCostUsd: z.number().nonnegative(),
  minPassRateLiftOverBaseline: z.number(),
});

export type QualityGateThresholds = z.infer<typeof QualityGateThresholdsSchema>;

export interface AgentExecutionOutput {
  answer: string;
  inputTokens: number;
  outputTokens: number;
  toolCalls: string[];
  latencyMs?: number;
}

export interface AgentRunner {
  readonly id: string;
  readonly label: string;
  readonly usesTools: boolean;
  run(evalCase: EvalCase, trialIndex: number): Promise<AgentExecutionOutput>;
}

export interface TrialResult {
  caseId: string;
  trialIndex: number;
  passed: boolean;
  score: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  toolCalls: string[];
  answer: string;
  error?: string;
}

export interface AggregateStats {
  totalTrials: number;
  passedTrials: number;
  passRate: number;
  meanScore: number;
  scoreStdDev: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  meanCostUsd: number;
  totalCostUsd: number;
  avgToolCalls: number;
}

export interface CaseSummary {
  caseId: string;
  category: EvalCase['category'];
  passRate: number;
  meanScore: number;
  scoreStdDev: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  meanCostUsd: number;
}

export interface RunnerEvaluation {
  runnerId: string;
  runnerLabel: string;
  usesTools: boolean;
  aggregate: AggregateStats;
  byCase: CaseSummary[];
  trials: TrialResult[];
}

export interface GateViolation {
  metric: string;
  actual: number;
  threshold: number;
  message: string;
}

export interface GateCheckResult {
  passed: boolean;
  thresholds: QualityGateThresholds;
  violations: GateViolation[];
}

export interface BenchmarkReport {
  generatedAt: string;
  datasetSize: number;
  trialsPerCase: number;
  baseline: RunnerEvaluation;
  candidate: RunnerEvaluation;
  delta: {
    passRateLift: number;
    scoreLift: number;
    p95LatencyDeltaMs: number;
    meanCostDeltaUsd: number;
  };
  gateCheck?: GateCheckResult;
}
