import type { BenchmarkReport } from '../types.js';

export interface BraintrustLogOptions {
  apiKey?: string;
  projectName?: string;
  experimentName?: string;
  fetchImpl?: typeof fetch;
}

export interface BraintrustLogResult {
  sent: boolean;
  reason?: string;
  experimentId?: string;
}

/**
 * Optionally logs benchmark results to Braintrust via its REST API.
 * Gracefully skips when BRAINTRUST_API_KEY is not configured.
 */
export async function logReportToBraintrust(
  report: BenchmarkReport,
  options: BraintrustLogOptions = {},
): Promise<BraintrustLogResult> {
  const apiKey = options.apiKey ?? process.env.BRAINTRUST_API_KEY;
  if (!apiKey) {
    return { sent: false, reason: 'BRAINTRUST_API_KEY not set; skipped remote logging.' };
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const projectName = options.projectName ?? process.env.BRAINTRUST_PROJECT ?? 'agent-eval-gate';
  const experimentName =
    options.experimentName ?? `ci-gate-${report.generatedAt.slice(0, 19).replace(/[:T]/g, '-')}`;

  const projectRes = await fetchFn('https://api.braintrust.dev/v1/project', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: projectName }),
  });

  if (!projectRes.ok) {
    throw new Error(`Braintrust project API failed with status ${projectRes.status}`);
  }
  const project = (await projectRes.json()) as { id: string };

  const expRes = await fetchFn('https://api.braintrust.dev/v1/experiment', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      project_id: project.id,
      name: experimentName,
      metadata: {
        baselinePassRate: report.baseline.aggregate.passRate,
        candidatePassRate: report.candidate.aggregate.passRate,
        passRateLift: report.delta.passRateLift,
        gatePassed: report.gateCheck?.passed ?? null,
      },
    }),
  });

  if (!expRes.ok) {
    throw new Error(`Braintrust experiment API failed with status ${expRes.status}`);
  }
  const experiment = (await expRes.json()) as { id: string };

  const events = report.candidate.trials.map((t) => ({
    id: `${t.caseId}-trial-${t.trialIndex}`,
    input: { caseId: t.caseId, trialIndex: t.trialIndex },
    output: t.answer,
    scores: {
      pass: t.score,
    },
    metrics: {
      latency_ms: t.latencyMs,
      cost_usd: t.costUsd,
      input_tokens: t.inputTokens,
      output_tokens: t.outputTokens,
    },
    metadata: {
      toolCalls: t.toolCalls,
      runnerId: report.candidate.runnerId,
    },
  }));

  const insertRes = await fetchFn(
    `https://api.braintrust.dev/v1/experiment/${experiment.id}/insert`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ events }),
    },
  );

  if (!insertRes.ok) {
    throw new Error(`Braintrust insert API failed with status ${insertRes.status}`);
  }

  return { sent: true, experimentId: experiment.id };
}
