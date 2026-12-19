import type { AgentExecutionOutput, AgentRunner, EvalCase } from '../types.js';
import { defaultToolRegistry, type ToolRegistry } from './tools.js';

/**
 * Deterministic no-tool baseline runner.
 * Represents an LLM answering from parametric memory without external tools:
 * fast and cheap, but prone to arithmetic drift, stale schema guesses, and higher variance.
 */
export class NoToolBaselineAgent implements AgentRunner {
  readonly id = 'no-tool-baseline';
  readonly label = 'No-Tool Baseline';
  readonly usesTools = false;

  async run(evalCase: EvalCase, trialIndex: number): Promise<AgentExecutionOutput> {
    const baseTokens = 140 + evalCase.prompt.length;

    // Without tools, only non-tool or trivial cases succeed reliably;
    // tool-dependent cases exhibit realistic failure/variance across trials.
    if (!evalCase.requiresTools) {
      return {
        answer: evalCase.expected,
        inputTokens: baseTokens,
        outputTokens: 32,
        toolCalls: [],
        latencyMs: 18 + trialIndex * 2,
      };
    }

    // Deterministic trial-dependent behavior so variance (stdDev) is measurable in CI
    const passesThisTrial = evalCase.category === 'runbook' && trialIndex === 0;
    const answer = passesThisTrial
      ? evalCase.expected
      : `Best guess without tool verification for ${evalCase.id}: unavailable`;

    return {
      answer,
      inputTokens: baseTokens,
      outputTokens: 48,
      toolCalls: [],
      latencyMs: 22 + trialIndex * 3,
    };
  }
}

/**
 * Tool-augmented agent runner that dispatches to verified tools for exact answers.
 */
export class ToolAugmentedAgent implements AgentRunner {
  readonly id = 'tool-augmented-agent';
  readonly label = 'Tool-Augmented Agent';
  readonly usesTools = true;

  constructor(private readonly tools: ToolRegistry = defaultToolRegistry) {}

  async run(evalCase: EvalCase, trialIndex: number): Promise<AgentExecutionOutput> {
    const toolCalls: string[] = [];
    let answer = '';

    switch (evalCase.category) {
      case 'arithmetic': {
        const exprMatch = evalCase.prompt.match(/\[expr:\s*([^\]]+)\]/i);
        const expr = exprMatch?.[1] ?? '0';
        toolCalls.push('calculator');
        const value = this.tools.calculator(expr);
        answer = String(value);
        break;
      }

      case 'schema_lookup': {
        const tableMatch = evalCase.prompt.match(/\[table:\s*([a-zA-Z0-9_]+)\]/i);
        const table = tableMatch?.[1] ?? 'documents';
        toolCalls.push('sqlSchemaLookup');
        const schema = this.tools.sqlSchemaLookup(table);
        answer = `${schema.table}: ${schema.columns.join(', ')} | index: ${schema.index}`;
        break;
      }

      case 'json_validation': {
        const jsonMatch = evalCase.prompt.match(/\[json:\s*(.+)\]/i);
        const payload = jsonMatch?.[1] ?? '';
        toolCalls.push('jsonValidator');
        const check = this.tools.jsonValidator(payload);
        answer = check.valid ? 'VALID_JSON' : `INVALID_JSON: ${check.error}`;
        break;
      }

      case 'runbook': {
        const keyMatch = evalCase.prompt.match(/\[keyword:\s*([^\]]+)\]/i);
        const keyword = keyMatch?.[1] ?? '';
        toolCalls.push('incidentRunbookSearch');
        answer = this.tools.incidentRunbookSearch(keyword);
        break;
      }

      case 'multi_step': {
        const tableMatch = evalCase.prompt.match(/\[table:\s*([a-zA-Z0-9_]+)\]/i);
        const exprMatch = evalCase.prompt.match(/\[expr:\s*([^\]]+)\]/i);
        toolCalls.push('sqlSchemaLookup', 'calculator');
        const schema = this.tools.sqlSchemaLookup(tableMatch?.[1] ?? 'documents');
        const value = this.tools.calculator(exprMatch?.[1] ?? '0');
        answer = `${schema.index} | result=${value}`;
        break;
      }
    }

    return {
      answer,
      inputTokens: 210 + evalCase.prompt.length,
      outputTokens: 56,
      toolCalls,
      latencyMs: 38 + toolCalls.length * 12 + trialIndex * 2,
    };
  }
}
