/**
 * Coordinator thread folding.
 *
 * A coordinator's thread is the conversation the user has with `front` plus the
 * worker blocks the server writes into its log. The coordinator's own tool
 * use is not part of that conversation: a `lattice session new` call is
 * already shown by the worker block that follows it, a `lattice session send`
 * by the answered line, and anything else it runs (reading a file, writing a
 * brief) is machinery the user may want to know happened but not to read. So
 * dispatch and send calls are dropped, and every other tool call and thinking
 * block between two pieces of conversation is folded into one quiet line that
 * opens to the ordinary rows. A tool call that waits on the user (a question,
 * a plan to approve) is conversation: its card is where the user answers, so
 * it stays in the thread like text.
 *
 * Pure: takes the render items the harness built and returns new ones. A
 * message that is all conversation keeps its identity; only a message that
 * mixes text with machinery is split, and its first text part keeps the
 * original id so annotations and jump targets still resolve.
 */

import { emptyToolCallCounts, summariseToolCalls, tallyToolCall, toolCallHint, toolCallKind, type ToolCallCounts } from '@liggi/agent-ui-toolkit';
import type { RenderItem } from '../hooks/useHarnessSession';
import { isBlankText } from './blank-text';
import type { DisplayContentBlock } from '../types';

type FoldedItem = Extract<RenderItem, { kind: 'folded' }>;

/** `lattice session new …` / `lattice session send …`, however the CLI is spelled or wrapped. */
const SESSION_DISPATCH_OR_SEND = /(?:^|[\s'"`;&|(])(?:\S*\/)?lattice\s+session\s+(?:new|send)\b/;

function commandOf(block: DisplayContentBlock): string | null {
  const input = (block as { input?: Record<string, unknown> }).input;
  const command = input?.command;
  if (typeof command === 'string') return command;
  if (Array.isArray(command)) return command.map(String).join(' ');
  return null;
}

/** A tool call the thread already shows in the worker's own shape. */
export function isSessionDispatchOrSend(block: DisplayContentBlock): boolean {
  if (block.type !== 'tool_use') return false;
  const command = commandOf(block);
  return command !== null && SESSION_DISPATCH_OR_SEND.test(command);
}

/** Tool calls that wait on the user, answered on their own card. */
const WAITS_ON_USER = new Set(['AskUserQuestion', 'ExitPlanMode', 'exit_plan_mode']);

/** Text, or a tool call the user answers on its own card. */
function isConversation(block: DisplayContentBlock): boolean {
  return block.type === 'text' || (block.type === 'tool_use' && WAITS_ON_USER.has((block as { name?: string }).name ?? ''));
}

/** The detail line for a tool call: the command, the path, the pattern. */
function hintFor(block: DisplayContentBlock): string | null {
  if (block.type !== 'tool_use') return null;
  const { name, input } = block as { name?: string; input?: Record<string, unknown> };
  return toolCallHint(name ?? '', input);
}

function count(items: readonly RenderItem[], counts: ToolCallCounts): void {
  for (const item of items) {
    if (item.kind === 'group') {
      counts.reads += item.group.toolCalls.length;
    } else if (item.kind === 'folded') {
      count(item.items, counts);
    } else if (Array.isArray(item.message.content)) {
      for (const block of item.message.content) {
        if (block.type === 'thinking') counts.thinking += 1;
        else if (block.type === 'tool_use') tallyToolCall(counts, (block as { name?: string }).name ?? '');
      }
    }
  }
}

interface Activity { label: string; hint: string | null }

function activityFor(block: DisplayContentBlock): Activity | null {
  if (block.type === 'thinking') return { label: 'Thinking', hint: null };
  if (block.type !== 'tool_use') return null;
  const hint = hintFor(block);
  const label = { command: 'Running a command', read: 'Reading', edit: 'Editing', other: 'Working' }[toolCallKind((block as { name?: string }).name ?? '')];
  return { label, hint };
}

/** The newest thing in a fold: what to say it is doing while it still is. */
function latestActivity(items: readonly RenderItem[]): Activity | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind === 'group') return { label: 'Reading', hint: item.group.latestHint ?? item.group.summary };
    if (item.kind === 'folded') return latestActivity(item.items);
    if (!Array.isArray(item.message.content)) continue;
    for (let b = item.message.content.length - 1; b >= 0; b--) {
      const activity = activityFor(item.message.content[b]);
      if (activity) return activity;
    }
  }
  return null;
}

function fold(items: RenderItem[]): FoldedItem {
  const counts = emptyToolCallCounts();
  count(items, counts);
  const first = items[0];
  const firstId = first.kind === 'group' ? first.group.id : first.kind === 'folded' ? first.id : first.message.messageId || first.message.id;
  return {
    kind: 'folded',
    id: `fold-${firstId}`,
    summary: summariseToolCalls(counts),
    latestHint: null,
    items,
    temporalState: 'historical',
  };
}

/** The same fold, said in the present tense, because the work is still going. */
function asActive(item: FoldedItem): FoldedItem {
  const activity = latestActivity(item.items);
  return {
    ...item,
    summary: activity?.label ?? 'Working',
    latestHint: activity?.hint ?? null,
    temporalState: 'active',
  };
}

/**
 * Something the coordinator did not write in this turn: the user's own message
 * or a worker block the server appended.
 * These land between the coordinator's tool calls without ending its turn, so
 * they must not turn work that is still running into history.
 */
function isInterruption(item: RenderItem): boolean {
  if (item.kind !== 'message') return false;
  const message = item.message;
  if (message.type === 'user') return true;
  return message.type === 'system';
}

/**
 * Fold a coordinator's render items. While `isStreaming`, the fold the
 * coordinator is still working in is marked active and says so in the present
 * tense. That fold is the last one with none of the coordinator's own
 * conversation after it — a worker report arriving mid-turn
 * is not the coordinator speaking, so it leaves the work where it is.
 */
export function foldCoordinatorMachinery(items: readonly RenderItem[], isStreaming: boolean): RenderItem[] {
  const out: RenderItem[] = [];
  let pending: RenderItem[] = [];

  const flush = () => {
    if (pending.length === 0) return;
    out.push(fold(pending));
    pending = [];
  };

  for (const item of items) {
    if (item.kind === 'group') {
      pending.push(item);
      continue;
    }
    if (item.kind === 'folded') {
      pending.push(...item.items);
      continue;
    }
    const message = item.message;
    // A quiet turn's blank reply is not the coordinator speaking, so it
    // neither shows nor splits the fold around it.
    if (message.type === 'assistant' && Array.isArray(message.content) && message.content.every(isBlankText)) continue;
    if (message.type !== 'assistant' || !Array.isArray(message.content) || message.content.every(isConversation)) {
      flush();
      out.push(item);
      continue;
    }

    // A message that is all machinery folds whole, keeping its identity.
    if (!message.content.some((block) => isConversation(block) || isSessionDispatchOrSend(block))) {
      pending.push(item);
      continue;
    }

    // Split an assistant message into its conversation (text) and machinery
    // (thinking, tool use) parts, in order.
    const baseId = message.messageId || message.id;
    let machinery: DisplayContentBlock[] = [];
    let part = 0;
    let textParts = 0;
    const pushMachinery = () => {
      if (machinery.length === 0) return;
      const id = `${baseId}#m${part++}`;
      pending.push({ kind: 'message', message: { ...message, id, messageId: id, content: machinery } });
      machinery = [];
    };
    for (const block of message.content) {
      if (isBlankText(block)) continue;
      if (isConversation(block)) {
        pushMachinery();
        flush();
        const id = textParts === 0 ? baseId : `${baseId}#t${part++}`;
        textParts += 1;
        out.push({ kind: 'message', message: { ...message, id, messageId: id, content: [block] } });
      } else if (isSessionDispatchOrSend(block)) {
        continue;
      } else {
        machinery.push(block);
      }
    }
    pushMachinery();
  }
  flush();

  if (isStreaming) {
    for (let i = out.length - 1; i >= 0; i--) {
      const item = out[i];
      if (item.kind === 'folded') { out[i] = asActive(item); break; }
      if (!isInterruption(item)) break;
    }
  }
  return out;
}
