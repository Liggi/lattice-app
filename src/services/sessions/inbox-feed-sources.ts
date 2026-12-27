/**
 * The server's own state, wired as the Inbox feed's sources
 * (`inbox-feed.ts`). Every read is local: SQLite and the job store.
 */

import { withoutQuietTurnMarker } from '../../constants/quiet-turn.js';
import { ConversationService } from './conversation-service.js';
import { SessionInfoService } from './session-info-service.js';
import { openDecisions } from './open-decision.js';
import { currentDecisions, pastDecisions } from './decision-collection.js';
import type { DecisionRecord } from '../../types/decision-collection.js';
import { readProjectState } from './project-state.js';
import { foldedWorkerStates } from './worker-events.js';
import { inboxDismissals } from './inbox-dismissals.js';
import { getEvents } from '../../session-history/repository.js';
import { endsAskingTurn } from '../../types/decisions.js';
import { sessionTitle, UNNAMED_SESSION } from '../../types/session-title.js';
import { sessionTopic } from './session-topic.js';
import { InsightsEngine } from '../insights/insights-engine.js';
import { pluginInboxProviders } from '../plugins/plugin-registry.js';
import { pluginInboxItem } from './inbox-plugin-items.js';
import { createLogger } from '../infrastructure/logger.js';
import type { InboxItem } from '../../types/inbox-feed.js';
import { decisionTitle, type InboxConversation, type InboxSources } from './inbox-feed.js';

const logger = createLogger('InboxFeedSources');

const MAX_CONVERSATIONS = 500;
const MAX_EXCERPT_CHARS = 320;
const MAX_CONTEXT_CACHE = 500;

/** Cached fallback context excerpts per `${conversationId}:${decisionSeq}` (events at a seq are immutable). */
const decisionContexts = new Map<string, string | null>();

/** Pulls plain text from a harness `content` event, skipping thinking/tool blocks. Exported for tests. */
export function assistantTextFromEvent(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const record = data as { role?: unknown; text?: unknown; content?: unknown; blocks?: unknown; block?: unknown };
  if (record.role && record.role !== 'assistant') return '';
  if (typeof record.text === 'string') return record.text;
  if (typeof record.content === 'string') return record.content;
  const blocks = Array.isArray(record.blocks)
    ? record.blocks
    : Array.isArray(record.content)
      ? record.content
      : record.block && typeof record.block === 'object'
        ? [record.block]
        : [];
  const parts: string[] = [];
  for (const block of blocks) {
    if (block && typeof block === 'object' && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string') {
      parts.push((block as { text: string }).text);
    }
  }
  return parts.join('\n');
}

/** The opening of the asking turn's message, cut at a sentence end rather than mid-word. Exported for tests. */
export function summarizeAssistantTurn(raw: string): string | null {
  const cleaned = withoutQuietTurnMarker(raw)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (cleaned.length === 0) return null;
  let out = cleaned[0];
  if (out.length < 160 && cleaned.length > 1) {
    out = `${out}\n\n${cleaned[1]}`;
  }
  if (out.length <= MAX_EXCERPT_CHARS) return out;
  const head = out.slice(0, MAX_EXCERPT_CHARS);
  const sentenceEnd = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('? '), head.lastIndexOf('! '));
  if (sentenceEnd >= MAX_EXCERPT_CHARS / 3) return head.slice(0, sentenceEnd + 1);
  return `${head.slice(0, head.lastIndexOf(' ')).trimEnd()}…`;
}

/**
 * Fallback cold-read context for legacy `lattice ask` cards that carry neither
 * `context` bullets nor `detail`: extracts the assistant message written in the
 * same asking turn from local SQLite events.
 */
function decisionContextOf(conversationId: string, decisionSeq: number): string | null {
  const key = `${conversationId}:${decisionSeq}`;
  if (decisionContexts.has(key)) return decisionContexts.get(key) ?? null;
  const after = getEvents(conversationId, { fromSeq: decisionSeq + 1, toSeq: decisionSeq + 40 });
  const afterChunks: string[] = [];
  for (const event of after) {
    if (event.type === 'content') {
      const text = assistantTextFromEvent(event.data);
      if (text) afterChunks.push(text);
    }
    if (endsAskingTurn(event)) break;
  }
  let excerpt = summarizeAssistantTurn(afterChunks.join(''));
  if (!excerpt && decisionSeq > 1) {
    const before = getEvents(conversationId, { fromSeq: Math.max(1, decisionSeq - 30), toSeq: decisionSeq - 1 });
    const beforeChunks: string[] = [];
    for (let i = before.length - 1; i >= 0; i -= 1) {
      const event = before[i];
      if (event.type === 'user:sent' || endsAskingTurn(event)) break;
      if (event.type === 'content') {
        const text = assistantTextFromEvent(event.data);
        if (text) beforeChunks.unshift(text);
      }
    }
    excerpt = summarizeAssistantTurn(beforeChunks.join(''));
  }
  if (decisionContexts.size >= MAX_CONTEXT_CACHE) {
    const oldest = decisionContexts.keys().next().value;
    if (oldest !== undefined) decisionContexts.delete(oldest);
  }
  decisionContexts.set(key, excerpt);
  return excerpt;
}

/** Named as the sidebar names them (`sessionTitle`): the user's name, the project's, the mission, the purpose, the prompt unless it is a bare link. */
async function openConversations(): Promise<InboxConversation[]> {
  const { conversations } = ConversationService.getInstance().listConversations({ archived: false, limit: MAX_CONVERSATIONS });
  const ids = conversations.map((conversation) => conversation.conversationId);
  const info = SessionInfoService.getInstance().getSessionInfoBatch(ids, { includeIdentityImage: false });
  const insights = await InsightsEngine.getInstance().getCachedInsightsForSessions(ids);
  return conversations.map((conversation) => {
    const row = info.get(conversation.conversationId);
    const read = insights.get(conversation.conversationId);
    const title = sessionTitle({
      customName: row?.custom_name,
      projectName: row?.project_name,
      mission: read?.context?.mission,
      purpose: read?.purpose,
      initialPrompt: conversation.initialPrompt,
      topic: sessionTopic(conversation.conversationId, conversation.initialPrompt),
    });
    return {
      conversationId: conversation.conversationId,
      title: title ?? UNNAMED_SESSION,
      pickedUpFrom: conversation.pickedUpFrom ?? null,
      coordinator: conversation.coordinator,
    };
  });
}

async function readPluginInboxItems(now: number): Promise<InboxItem[]> {
  const out: InboxItem[] = [];
  for (const { pluginId, provider } of pluginInboxProviders()) {
    try {
      const provided = await provider.list(now);
      for (const item of provided ?? []) {
        out.push(pluginInboxItem(pluginId, item));
      }
    } catch (error) {
      logger.warn('Plugin Inbox provider failed; skipping', { pluginId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return out;
}

export async function readInboxSources(now = Date.now()): Promise<InboxSources> {
  const dismissals = inboxDismissals();
  const [conversations, pluginItems] = await Promise.all([
    openConversations(),
    readPluginInboxItems(now),
  ]);
  return {
    now,
    conversations,
    openDecisions,
    currentDecisions,
    project: readProjectState,
    workers: foldedWorkerStates,
    decisionContext: decisionContextOf,
    isDismissed: (id, signature) => dismissals.isDismissed(id, signature),
    pluginItems,
  };
}

/** The Decisions list's History, newest first, for every open session or one project. */
export async function readDecisionHistory(project?: string): Promise<DecisionRecord[]> {
  const conversations = await openConversations();
  const records: DecisionRecord[] = [];
  for (const conversation of conversations) {
    const { conversationId, title, coordinator } = conversation;
    if (project !== undefined && conversationId !== project) continue;
    const past = pastDecisions(conversationId);
    if (past.length === 0) continue;
    const state = coordinator ? readProjectState(conversationId) : null;
    const threads = [...(state?.open ?? []), ...(state?.closed ?? [])];
    for (const { seq: _seq, ...row } of past) {
      const thread = threads.find((candidate) => candidate.seq === row.asked.thread) as Parameters<typeof decisionTitle>[1];
      records.push({ ...row, conversationId, project: { id: conversationId, name: title, kind: coordinator ? 'project' : 'session' }, title: decisionTitle(row.asked, thread), holding: null, background: null });
    }
  }
  return records.sort((a, b) => b.since - a.since);
}
