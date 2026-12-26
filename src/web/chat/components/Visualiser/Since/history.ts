/**
 * A project's conversation as a list to read, and as one line for each thing
 * that happened. Every entry is one of the conversation's own events, drawn
 * from the same pipeline as Chat, and every line is that entry's own words:
 * nothing is summarised or inferred here. A failed job's line is the exception:
 * it is written for the coordinator, so its facts are put for a person.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import {
  DECISION_DISMISSED_EVENT, DECISION_WITHDRAWN_EVENT, endsAskingTurn, foldDecisions, placeDecisionsAtTurnEnd, withdrawnDecisionAnswers,
  type ThreadDecisions,
} from '@/types/decisions';
import { concealOpenExplainReasoning, foldExplains, splitSentences, type ExplainState } from '@/types/explain';
import { foldInbox } from '@/types/inbox';
import { readJobFailedLine } from '@/types/job-failed-line';
import { isBareWait, type WorkerReportedData } from '@/types/worker-events';
import { eventsToRenderItems } from '../../../hooks/useHarnessSession';
import type { ChatMessage } from '../../../types';
import { parseAnnotatedMessage } from '../../../utils/annotations-format';
import { hasVisibleText } from '../../../utils/blank-text';
import { typedText } from '../../../utils/typed-text';

/** How `job-stall-watch.ts` signs what it writes. */
const SERVER_SENDER = 'the server';

export interface Entry {
  id: string;
  /** Its first event, for finding it in Chat. */
  seq: number;
  at: number;
  message: ChatMessage;
  /** One of the user's own messages, as they typed it: what "since your message" counts from. */
  typed?: boolean;
  worker?: string;
}

export interface Line {
  /** The entry it opens. */
  id: string;
  at: number;
  kind: 'worker' | 'coordinator' | 'agent' | 'you' | 'answer' | 'closed' | 'trouble';
  text: string;
  /** The question an answer was to, or what was known about a job when it failed. */
  about?: string;
  worker?: string;
  sender?: string | null;
  /** Something the user did themselves, besides writing or answering. */
  yours?: boolean;
}

/** Whether a line tells the user something they haven't seen: it came after `seen`, and a reply also after the last one they read to its end. */
export const isNews = ({ at, kind, yours }: Line, seen: number, heard: number): boolean =>
  at > seen && !yours && kind !== 'you' && kind !== 'answer' && (kind !== 'coordinator' || at > heard);

export interface History {
  entries: Entry[];
  lines: Line[];
  decisions: ThreadDecisions;
  explains: ReadonlyMap<string, ExplainState>;
}

const typeOf = (event: SessionEvent): string => event.type;

/** Markdown's marks off, the words left as they are. */
function plain(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)+/, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])/g, '$1')
    .replace(/`+([^`]+)`+/g, '$1')
    .trim();
}

/** The first sentence of a message that says something, whole however long it is. */
export function openingOf(text: string): string {
  for (const line of text.split('\n')) {
    if (/^\s*(?:```|~~~|[-*_]{3,}\s*$|\|?\s*:?-{3,})/.test(line)) continue;
    const words = plain(line);
    if (/[\p{L}\p{N}]/u.test(words)) return splitSentences(words)[0];
  }
  return '';
}

export function textOf({ content }: ChatMessage): string {
  return typeof content === 'string' ? content : content.map((block) => (block.type === 'text' && 'text' in block ? String(block.text) : '')).filter(Boolean).join('\n');
}

/** A message without the steps its agent took between the words; null when it had none. */
function said(message: ChatMessage): ChatMessage | null {
  const content = typeof message.content === 'string' ? message.content : message.content.filter((block) => block.type === 'text');
  return hasVisibleText(textOf({ ...message, content })) ? { ...message, content } : null;
}

/** Where each message starts, and the last thing said in each finished turn. */
function readTurns(events: readonly SessionEvent[]): { starts: Map<string, number>; closing: Set<string> } {
  const starts = new Map<string, number>(), closing = new Set<string>();
  let last: string | null = null;
  for (const event of events) {
    if (typeOf(event) === 'content') {
      const { messageId, blocks, parentToolUseId } = event.data as { messageId?: string; blocks?: { type: string; text?: string }[]; parentToolUseId?: string | null };
      if (parentToolUseId) continue;
      const id = messageId ? `h-${messageId}` : `h-${event.seq}`;
      if (!starts.has(id)) starts.set(id, event.seq);
      if (blocks?.some(({ type, text }) => type === 'text' && text && hasVisibleText(text))) last = id;
    } else if (last && endsAskingTurn(event)) {
      closing.add(last);
      last = null;
    }
  }
  return { starts, closing };
}

export function historyOf(events: readonly SessionEvent[]): History {
  const inbox = foldInbox(events);
  const byId = foldDecisions(events), withdrawnAnswers = withdrawnDecisionAnswers(events);
  const { starts, closing } = readTurns(events);
  // Where it was sent, whether or not it has been read yet. Chat holds it above the reply box until then.
  const sent = inbox.items
    .filter(({ legacy, source }) => !legacy && (source === 'user' || source === 'agent' || source === 'side-question'))
    .map(({ event }) => ({ inputEvent: event, consumedByEvent: event }));
  const placed = placeDecisionsAtTurnEnd(concealOpenExplainReasoning(events));
  const { renderItems } = eventsToRenderItems(placed, false, new Map(), [], sent, inbox.hiddenInputSeqs);

  const entries: Entry[] = [], lines: Line[] = [];
  const cards = new Map<string, string>(), answered = new Set<string>();
  for (const item of renderItems) {
    if (item.kind !== 'message' || item.message.parentToolUseId) continue;
    const message = item.message.type === 'assistant' ? said(item.message) : item.message;
    if (!message) continue;
    const id = message.messageId, at = Date.parse(message.timestamp), base = { id, at };
    const entry: Entry = { id, at, message, seq: starts.get(id) ?? Number(/^h-(\d+)$/.exec(id)?.[1] ?? 0) };
    const text = message.type === 'user' ? typedText(message.content) : textOf(message);

    if (message.workerEvent) {
      const { type, data, reportSummary } = message.workerEvent;
      entry.worker = data.worker;
      if (type === 'worker:reported') {
        const report = data as WorkerReportedData;
        if (report.quietRepeat) continue;
        const opening = reportSummary?.title ?? openingOf(report.text);
        if (opening && !isBareWait(report.text)) lines.push({ ...base, kind: 'worker', worker: data.worker, text: opening });
      }
    } else if (message.decisionAnswer) {
      const { decisionId, inboxId } = message.decisionAnswer;
      if (withdrawnAnswers.has(inboxId)) continue;
      const asked = byId.get(decisionId)?.asked;
      const verb = answered.has(decisionId) ? 'You changed your answer to' : asked?.options.some(({ label }) => label === text) ? 'You chose' : 'You answered';
      answered.add(decisionId);
      lines.push({ ...base, kind: 'answer', text: `${verb} “${text}”`, about: asked?.question });
    } else if (message.decision) {
      cards.set(message.decision.id, id);
    } else if (message.dismissal) {
      lines.push({ ...base, kind: 'closed', yours: true, text: `${message.dismissal.action === 'dismissed' ? 'You dismissed' : 'You brought back'} “${message.dismissal.label}”` });
    } else if (message.explain) {
      lines.push({ ...base, kind: 'coordinator', text: message.explain.prompt });
    } else if (message.type === 'error') {
      lines.push({ ...base, kind: 'trouble', text: message.errorTitle ?? openingOf(text) });
    } else if (message.type === 'user') {
      if (message.attribution) {
        const { sender } = message.attribution, failure = sender === SERVER_SENDER ? readJobFailedLine(text) : null;
        lines.push({ ...base, kind: 'agent', sender, ...(failure ? { text: failure.title, about: failure.detail, worker: failure.worker } : { text: openingOf(text) }) });
      } else if (!message.sideQuestion) {
        entry.typed = true;
        // Notes on a passage come in front of whatever was typed with them.
        const notes = parseAnnotatedMessage(text), opening = openingOf(notes ? notes.body || notes.annotations[0].note : text);
        lines.push({ ...base, kind: 'you', text: opening ? `You wrote “${opening}”` : 'You sent an attachment' });
      }
    } else if (message.type === 'assistant' && closing.has(id) && !isBareWait(text)) {
      const opening = openingOf(text);
      if (opening) lines.push({ ...base, kind: 'coordinator', text: opening });
    }
    entries.push(entry);
  }

  // A question that was closed without an answer, on the card it was on.
  for (const event of events) {
    const type = typeOf(event);
    if (type !== DECISION_DISMISSED_EVENT && type !== DECISION_WITHDRAWN_EVENT) continue;
    const decision = byId.get((event.data as { id?: string }).id ?? ''), card = decision && cards.get(decision.asked.id);
    if (!card || !(type === DECISION_DISMISSED_EVENT ? decision.dismissed : decision.withdrawn)) continue;
    lines.push({ id: card, at: event.timestamp, kind: 'closed', yours: type === DECISION_DISMISSED_EVENT, text: type === DECISION_DISMISSED_EVENT ? 'You dismissed the question' : 'The question was taken back', about: decision.asked.question });
  }
  lines.sort((a, b) => a.at - b.at);
  return { entries, lines, decisions: { byId, withdrawnAnswers }, explains: foldExplains(events) };
}
