import { createContext } from 'react';
import type { WorkerGlyph } from './SessionStateIcon';
import type { WorkerCardState } from '@/types/worker-events';
import { defaultCompactThresholdForModel } from '@/session-history/context-tokens';

/** What says which solid a session or worker is: its provider, its model, and its role when it has one. */
export interface GlyphSource {
  provider?: string | null;
  model?: string | null;
  role?: WorkerCardState['role'];
}

/**
 * The session's or worker's kind as a glyph. The chief of staff is the bulb
 * whatever it runs on. Otherwise the provider is the solid (Codex an
 * octahedron, Gemini a prism, anything else the cube), and a Claude worker on
 * Fable is the cube with a lit core. Undefined is the plain cube.
 */
export function workerGlyph(worker: GlyphSource): WorkerGlyph | undefined {
  if (worker.role?.chiefOfStaff) return { shape: 'bulb' };
  const model = (worker.model ?? '').toLowerCase();
  if (worker.provider === 'codex') return { shape: 'octa' };
  // Gemini runs under the Antigravity harness; its models are named `agy:gemini-…` or `gemini-…`.
  if (worker.provider === 'antigravity' || /^(agy:)?gemini/.test(model)) return { shape: 'prism' };
  if (model.startsWith('claude-fable')) return { shape: 'cube', core: true };
  return undefined;
}

/**
 * How full a session's context is, from 0 to 1, for the icon's level: its
 * current context against the size at which Lattice compacts it. `limit` is
 * the server's own threshold when it sent one; without it the default for the
 * model stands in. Null when the size is not known, which draws no level.
 */
export function contextUsed(
  source: { contextTokens?: number | null; contextLimitTokens?: number | null; provider?: string | null; model?: string | null },
): number | null {
  const tokens = source.contextTokens;
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) return null;
  const limit = source.contextLimitTokens && source.contextLimitTokens > 0
    ? source.contextLimitTokens
    : defaultCompactThresholdForModel(source.model, source.provider);
  return Math.min(1, tokens / limit);
}

/**
 * The coordinator's workers by id, so a worker's card in the thread draws the
 * same glyph as its row in the panel: its role is known only from the workers
 * endpoint, not from the event.
 */
export const WorkersByIdContext = createContext<ReadonlyMap<string, Pick<WorkerCardState, 'model' | 'role' | 'provider'>>>(new Map());
