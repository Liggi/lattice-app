export interface CodexModelEntry {
  id: string;
  label: string;
  description: string;
  composerSelectable: boolean;
  efforts: string[];
  /** Listed under "Older models" in the model picker. */
  other?: boolean;
  /** The model to use instead. Set means new sessions, resumes and switches refuse this id. */
  supersededBy?: string;
  /** Runs on the OpenAI API when a key is saved in Settings, otherwise on Codex's own sign-in. */
  apiKeyBilled?: boolean;
}

export interface CodexEffortEntry {
  id: string;
  label: string;
  description: string;
}

// Ordered by capability (top = strongest, bottom = fastest), with prior-gen
// 5.6 models folded under "Older models".
export const CODEX_MODELS: CodexModelEntry[] = [
  {
    id: 'gpt-6.3-astra',
    label: 'Astra 6.3',
    description: 'Newest Astra for complex coding, design and research. Billed to your OpenAI API key if you have saved one',
    composerSelectable: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'],
    apiKeyBilled: true,
  },
  {
    id: 'gpt-6.2-astra',
    label: 'Astra 6.2',
    description: 'Previous Astra. Billed to your OpenAI API key if you have saved one',
    composerSelectable: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
    apiKeyBilled: true,
  },
  {
    id: 'gpt-6-astra',
    label: 'Astra 6',
    description: 'Original Astra for complex, demanding work',
    composerSelectable: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
  },
  {
    id: 'gpt-6.1-sol',
    label: 'Sol 6.1',
    description: 'Capable model for sustained coding and agent work',
    composerSelectable: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
  },
  {
    id: 'gpt-5.6-sol',
    label: 'Sol 5.6',
    description: 'Latest frontier agentic coding model',
    composerSelectable: true,
    other: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
  },
  {
    id: 'gpt-5.6-terra',
    label: 'Terra 5.6',
    description: 'Balanced agentic coding model for everyday work',
    composerSelectable: true,
    other: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
  },
  {
    id: 'gpt-5.6-luna',
    label: 'Luna 5.6',
    description: 'Fast and affordable agentic coding model',
    composerSelectable: true,
    other: true,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'gpt-5.4',
    label: 'GPT-5.4',
    description: 'Strong model for everyday coding',
    composerSelectable: false,
    efforts: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'gpt-5.4-mini',
    label: 'GPT-5.4 Mini',
    description: 'Superseded, kept so older runs show their model',
    composerSelectable: false,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    supersededBy: 'gpt-5.6-luna',
  },
  {
    id: 'gpt-5.3-codex-spark',
    label: 'GPT-5.3 Codex Spark',
    description: 'Ultra-fast coding model',
    composerSelectable: false,
    efforts: ['low', 'medium', 'high', 'xhigh'],
  },
];

export const CODEX_EFFORTS: CodexEffortEntry[] = [
  {
    id: 'low',
    label: 'Low',
    description: 'Fast responses with lighter reasoning',
  },
  {
    id: 'medium',
    label: 'Medium',
    description: 'Balances speed and reasoning depth for everyday tasks',
  },
  {
    id: 'high',
    label: 'High',
    description: 'Greater reasoning depth for complex problems',
  },
  {
    id: 'xhigh',
    label: 'Extra high',
    description: 'Extra high reasoning depth for complex problems',
  },
  {
    id: 'max',
    label: 'Max',
    description: 'Maximum reasoning depth for the hardest problems',
  },
  {
    id: 'ultra',
    label: 'Ultra',
    description: 'Maximum reasoning with automatic task delegation',
  },
  {
    id: 'persistent',
    label: 'Persistent',
    description: 'Keep working on long-running tasks',
  },
];

export const DEFAULT_CODEX_MODEL_ID = 'gpt-6-astra';
export const DEFAULT_CODEX_EFFORT = 'xhigh';

export function getCodexModel(id: string): CodexModelEntry | undefined {
  return CODEX_MODELS.find((model) => model.id === id);
}

/** The Codex model provider defined for API-key models in codex-app-server-client.ts. */
export const CODEX_API_KEY_PROVIDER = 'openai_api';

/** The Codex provider a new thread on `id` starts on, or undefined for the provider in the user's Codex config. */
export function codexModelProvider(id: string | null | undefined, hasApiKey: boolean): string | undefined {
  return hasApiKey && id && getCodexModel(id)?.apiKeyBilled ? CODEX_API_KEY_PROVIDER : undefined;
}

export function formatCodexModelLabel(id: string): string {
  return getCodexModel(id)?.label ?? id;
}

export function effortsForCodexModel(id: string, levels?: CodexLevels): string[] {
  return levels?.[id] ?? getCodexModel(id)?.efforts ?? getCodexModel(DEFAULT_CODEX_MODEL_ID)!.efforts;
}

export type CodexLevels = Record<string, string[]>;

export function codexEffortColumns(levels?: CodexLevels): CodexEffortEntry[] {
  const supported = new Set(CODEX_MODELS.filter(m => m.composerSelectable).flatMap(m => effortsForCodexModel(m.id, levels)));
  const columns = CODEX_EFFORTS.filter(e => supported.delete(e.id));
  for (const id of supported) {
    columns.push({ id, label: id[0].toUpperCase() + id.slice(1).replace(/[-_]/g, ' '), description: '' });
  }
  return columns;
}

// A capability added by Codex should never become the implicit default.
export function codexDefaultEffortForModel(model: string, preferred: string, levels?: CodexLevels): string {
  const efforts = effortsForCodexModel(model, levels);
  if (efforts.includes(preferred)) return preferred;
  return [...efforts].reverse().find(id => id !== 'persistent' && CODEX_EFFORTS.some(e => e.id === id)) ?? efforts[0];
}
