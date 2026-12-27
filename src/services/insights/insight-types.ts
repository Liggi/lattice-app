/**
 * Canonical insight-domain types.
 */

// All LLM-costed operations across insights + related analysis flows
export type LLMOperationType =
  | 'GENERATE'
  | 'PATCH'
  | 'REFRESH'
  | 'QUICK_CHECK'
  | 'MERGE_DECISION'
  | 'FAST_PATCH'
  | 'METADATA_EVAL'
  | 'CURRENT_WORK'
  | 'THREAD_TAG'
  | 'THREAD_REFLECT'
  | 'SESSION_REVIEW'
  | 'WALKTHROUGH_GEN'
  | 'WALKTHROUGH_SCOPE'
  | 'TURN_CAPTURE'
  | 'PERMISSION_PATTERNS'
  | 'SESSION_SUMMARY'
  | 'WORKER_ACTIVITY'
  | 'WORKER_WAIT_PHRASE'
  | 'WORKER_REPORT_SUMMARY'
  | 'NOTE_GIST'
  | 'JOURNAL'
  | 'JOURNAL_HABITS'
  | 'PROJECT_NAME'
  | 'CHATGPT_PLAN_SETUP'
  // Non-Anthropic spenders, added 2026-08-28. These billed real money for
  // months while writing nothing here, which is why every cost figure Lattice
  // produced before today was Anthropic-only and read like the whole bill.
  | 'GEMINI_CONSULT'
  | 'GEMINI_IMAGE'
  | 'AMBIENT_SCAN'
  | 'NEEDS_YOU'
  | 'MISSION_FIT'
  | 'EXPLAIN_BACK';

// Canonical trigger vocabulary
export type InsightTrigger =
  | 'file_change'
  | 'initial'
  | 'user_message'
  | 'completion'
  | 'tool_use'
  | 'scheduled'
  | 'manual'
  | 'missing_fields'
  | 'cold_start'
  | 'stale_refresh'
  | 'api_request'
  | 'pulse'
  | 'background_stale_refresh';
