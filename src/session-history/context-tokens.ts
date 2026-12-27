/**
 * A session's current context size, from the newest authoritative
 * measurement in its event log. Pure: shared by the server's compaction
 * policy and the CLI, which reads SQLite directly.
 *
 * Claude reports per-call usage on every assistant message; Codex reports
 * only per-turn usage on turn:end. Either way the context is input + cache
 * creation + cache read (input being the uncached remainder; the Codex
 * adapter splits it that way since 2026-09-19, before which its turn:end
 * input_tokens held the whole prompt and this sum over-counts old events).
 * A compaction boundary carries the post-compaction size when the provider
 * gives one. Codex boundaries logged before 2026-12-24 have none, so the size
 * after those is unknown until the next turn.
 */

interface UsageFields {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

function sumUsage(usage: UsageFields): number {
  return (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
}

export interface UsageEventLike {
  type: string;
  data: unknown;
}

export function contextTokensOf(events: readonly UsageEventLike[], provider: string | null): number | null {
  return contextTokensNewestFirst([...events].reverse(), provider);
}

/** The same, walking events already ordered newest first; stops reading at the first measurement. */
export function contextTokensNewestFirst(events: Iterable<UsageEventLike>, provider: string | null): number | null {
  for (const event of events) {
    if (event.type === 'turn:end') {
      const data = event.data as { compact?: boolean; postTokens?: number; usage?: UsageFields } | undefined;
      if (data?.compact) return typeof data.postTokens === 'number' ? data.postTokens : null;
      // Codex reports zero usage for a turn with no completion (its own
      // compaction turn, an interrupted turn, a safety-blocked turn); that
      // is not a measurement, so keep walking to the last real one.
      if (provider === 'codex' && data?.usage && sumUsage(data.usage) > 0) return sumUsage(data.usage);
      continue;
    }
    if (event.type === 'content') {
      // A subagent's messages are in the same log (parentToolUseId set) and
      // report the subagent's own context, not this session's.
      const data = event.data as { apiUsage?: UsageFields; parentToolUseId?: string | null } | undefined;
      if (data?.apiUsage && data.parentToolUseId == null) return sumUsage(data.apiUsage);
    }
  }
  return null;
}

/** "132K" / "1.2M" / "850" for display. */
export function formatContextTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

export const DEFAULT_COMPACT_THRESHOLD_TOKENS = 200_000;
export const LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS = 400_000;
/** Gemini through Antigravity: sessions ran to 450-490K before compacting at 400K, so they compact earlier. */
export const GEMINI_COMPACT_THRESHOLD_TOKENS = 250_000;

/**
 * Default auto-compaction threshold for a model/provider: 400K for 1M-window
 * Claude models (Claude 5+, `[1m]`), 250K for Gemini/Antigravity, 200K for
 * smaller-window or Codex models. Pure so both the compaction policy and `session show` agree.
 */
export function defaultCompactThresholdForModel(
  model?: string | null,
  provider?: string | null,
): number {
  if (provider === 'antigravity') return GEMINI_COMPACT_THRESHOLD_TOKENS;
  const id = (model ?? '').trim().toLowerCase();
  if (!id) return DEFAULT_COMPACT_THRESHOLD_TOKENS;
  if (/^(agy:|gemini-)/.test(id)) return GEMINI_COMPACT_THRESHOLD_TOKENS;
  if (/\[1m\]/.test(id)) return LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS;
  if (/^claude-(opus-5|fable-5|sonnet-5)/.test(id)) return LARGE_WINDOW_COMPACT_THRESHOLD_TOKENS;
  return DEFAULT_COMPACT_THRESHOLD_TOKENS;
}
