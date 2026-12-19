export interface ToolRegistry {
  calculator(expression: string): number;
  sqlSchemaLookup(tableName: string): { table: string; columns: string[]; index: string };
  jsonValidator(payload: string): { valid: boolean; error?: string };
  incidentRunbookSearch(keyword: string): string;
}

const SCHEMA_CATALOG: Record<string, { table: string; columns: string[]; index: string }> = {
  documents: {
    table: 'public.documents',
    columns: ['id (uuid)', 'content (text)', 'metadata (jsonb)', 'embedding (vector(1536))'],
    index: 'documents_embedding_hnsw_idx (hnsw vector_cosine_ops)',
  },
  eval_runs: {
    table: 'public.eval_runs',
    columns: ['id (uuid)', 'commit_sha (text)', 'pass_rate (numeric)', 'p95_latency_ms (numeric)'],
    index: 'eval_runs_commit_sha_idx (btree)',
  },
};

const RUNBOOK_ENTRIES: Record<string, string> = {
  '429': 'Enable exponential backoff with jitter and route traffic to the secondary pooler.',
  p95: 'Inspect slow queries with pg_stat_statements and verify HNSW ef_search tuning.',
  rls: 'Verify auth.uid() policy predicates and add a supporting btree index on tenant_id.',
};

export const defaultToolRegistry: ToolRegistry = {
  calculator(expression: string): number {
    const sanitized = expression.replace(/[^0-9+\-*/().\s]/g, '').trim();
    if (!sanitized) {
      throw new Error('Empty arithmetic expression');
    }
    // Safe arithmetic evaluation for numbers and +-*/() only
    const result = Function(`"use strict"; return (${sanitized});`)() as unknown;
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      throw new Error('Expression did not evaluate to a finite number');
    }
    return Number(result.toFixed(4));
  },

  sqlSchemaLookup(tableName: string) {
    const entry = SCHEMA_CATALOG[tableName.toLowerCase()];
    if (!entry) {
      throw new Error(`Unknown table: ${tableName}`);
    }
    return entry;
  },

  jsonValidator(payload: string) {
    try {
      JSON.parse(payload);
      return { valid: true };
    } catch (err) {
      return { valid: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  },

  incidentRunbookSearch(keyword: string) {
    const key = keyword.toLowerCase();
    for (const [k, v] of Object.entries(RUNBOOK_ENTRIES)) {
      if (key.includes(k)) return v;
    }
    return 'Escalate to on-call engineering lead and capture trace ID.';
  },
};
