#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import { NoToolBaselineAgent, ToolAugmentedAgent } from './agents/runners.js';
import { logReportToBraintrust } from './eval/braintrust.js';
import { formatMarkdownReport } from './eval/reporters.js';
import { runBenchmark } from './eval/runner.js';
import { EvalCaseSchema, QualityGateThresholdsSchema } from './types.js';

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

async function writeWithDir(filePath: string, content: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf8');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? 'run';

  if (command !== 'run') {
    console.error(`Unknown command "${command}". Usage: agent-eval-gate run --dataset <path>`);
    process.exit(2);
  }

  const datasetPath = getFlag(args, '--dataset') ?? 'datasets/core-agent-benchmark.json';
  const gatePath = getFlag(args, '--gate');
  const outPath = getFlag(args, '--out');
  const markdownPath = getFlag(args, '--markdown');
  const trials = Number(getFlag(args, '--trials') ?? '3');

  if (!Number.isInteger(trials) || trials < 1) {
    throw new Error(`Invalid --trials value: ${trials}`);
  }

  const rawDataset = JSON.parse(await readFile(datasetPath, 'utf8')) as unknown;
  const dataset = z.array(EvalCaseSchema).min(1).parse(rawDataset);

  const gateThresholds = gatePath
    ? QualityGateThresholdsSchema.parse(JSON.parse(await readFile(gatePath, 'utf8')))
    : undefined;

  const report = await runBenchmark({
    dataset,
    baseline: new NoToolBaselineAgent(),
    candidate: new ToolAugmentedAgent(),
    trialsPerCase: trials,
    gateThresholds,
  });

  const markdown = formatMarkdownReport(report);
  console.log(markdown);

  if (outPath) {
    await writeWithDir(outPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (markdownPath) {
    await writeWithDir(markdownPath, markdown);
  }

  const btResult = await logReportToBraintrust(report);
  if (btResult.sent) {
    console.log(`Logged experiment to Braintrust: ${btResult.experimentId}`);
  }

  if (report.gateCheck && !report.gateCheck.passed) {
    console.error('CI Quality Gate FAILED:');
    for (const v of report.gateCheck.violations) {
      console.error(`  - ${v.message}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[agent-eval-gate] Fatal error:', err);
  process.exit(1);
});
