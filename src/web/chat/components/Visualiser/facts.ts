/**
 * Reads a session's events into the few facts the visualiser draws: who is in a
 * turn, what kind of step they are on, when they write, what they left running,
 * and the pictures that came up. Everything here comes from events the page
 * already holds or could show in the transcript; nothing is summarised.
 */

import type { ContentData, ResultData, SessionEvent, TaskNotificationData, TaskStartedData, TaskUpdatedData } from '@liggi/agent-ui-harness/protocol';
import { OutputCollector } from '@/services/sessions/project-outputs-index';
import { PROJECT_NOTED_EVENT, USER_SENT_EVENT, withoutThreadRefs, type ProjectNotedData } from '@/types/project-state';
import type { InboxQueuedData } from '@/types/inbox';
import { commandKinds, toolKinds, type Kind } from '@/utils/work-activity';
import { isWorkerInput, stripContextRestore, type WorkerReportedData, type WorkerStartedData } from '@/types/worker-events';

export { commandKinds, type Kind };

export interface FactPicture {
  /** The same picture keeps the same key however often it is met. */
  key: string;
  src: string;
  caption: string;
  /** Shown to the user on purpose, rather than opened along the way. */
  shared: boolean;
  /** Pictures shown together in one message have the same one. */
  batch: string;
}

export type Fact = { t: number; who: string } & (
  | { k: 'turn'; open: boolean }
  | { k: 'act'; id: string; kinds: Kind[] }
  | { k: 'done'; id: string }
  | { k: 'say' }
  | { k: 'wait'; n: number }
  /** This one's attention moved to a piece of work, or to wherever a worker is. */
  | { k: 'on'; piece?: string; worker?: string }
  | { k: 'you' }
  | { k: 'replied' }
  | { k: 'reported' }
  | { k: 'task'; piece: string | null; text: string; moved: boolean }
  | { k: 'opened'; piece: string; name: string; about: string; next: string }
  | { k: 'closed'; piece: string }
  | { k: 'now'; text: string }
  | { k: 'picture'; picture: FactPicture }
);

export const threadPiece = (seq: number): string => `t${seq}`;
/** Words written for a note, without the markdown and thread numbers that mean nothing here. */
export const plain = (text: string | null | undefined): string => withoutThreadRefs(text ?? '').replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, '$1').replace(/[`*]+/g, '').trim();

/** An image block of this very session's own event, as the server served it. Anything else is left alone. */
function eventImage(block: unknown, sessionId: string): string | null {
  const source = (block as { type?: unknown; source?: { type?: unknown; url?: unknown; media_type?: unknown; data?: unknown } } | null)?.source;
  if ((block as { type?: unknown } | null)?.type !== 'image' || !source) return null;
  if (source.type === 'url' && typeof source.url === 'string' && source.url.startsWith(`/api/harness/${encodeURIComponent(sessionId)}/events/`)) return source.url;
  if (source.type === 'base64' && typeof source.data === 'string' && typeof source.media_type === 'string' && /^image\/(png|jpeg|webp|gif)$/.test(source.media_type)) return `data:${source.media_type};base64,${source.data}`;
  return null;
}

export interface FollowOptions {
  sessionId: string;
  /** What this session's own steps are filed under. */
  who: string;
  /** The conversation on screen, whose notes, workers and messages count; not one of its workers. */
  main: boolean;
  /** The transcript's own address for an image an agent showed by path (`localImageUrl`). */
  imageUrl: (path: string, version: string) => string | undefined;
}

/** Follows one session. Each call reads the events after the last one it saw. */
export function followSession({ sessionId, who, main, imageUrl }: FollowOptions): (events: readonly SessionEvent[]) => Fact[] {
  let last = 0;
  let facts: Fact[] = [];
  /** Steps under way: tool_use id → who is taking it. */
  const steps = new Map<string, string>();
  /** Turns known to be open. */
  const open = new Set<string>();
  /** Background tasks still running: task id → the tool_use that started it. */
  const tasks = new Map<string, string>();
  /** The call that first started each task. A subagent sent another message goes on under that one. */
  const origins = new Map<string, string>();
  let prose = '';
  let agentWrote = false;

  const turn = (t: number, person: string, is: boolean): void => {
    if (open.has(person) === is) return;
    if (is) open.add(person); else open.delete(person);
    facts.push({ k: 'turn', t, who: person, open: is });
  };
  /** A subagent works inside this session's log, under the call that started it. */
  const helper = (toolUseId: string): string => `${who}/${toolUseId}`;
  /** Closes subagents with neither an open call nor a running task behind them. */
  const settle = (t: number): void => {
    const running = new Set([who, ...[...steps.keys(), ...tasks.values()].map(helper)]);
    for (const person of [...open]) if (!running.has(person)) turn(t, person, false);
  };
  const picture = (t: number, person: string, batch: string, key: string, src: string, caption: string, shared: boolean): void => {
    facts.push({ k: 'picture', t, who: person, picture: { key, src, caption, shared, batch } });
  };
  const shown = (t: number, person: string, text: string, version: string): void => {
    if (!text.includes('/')) return;
    const collector = new OutputCollector({ mode: 'all' });
    collector.add({ messageId: version, text });
    for (const image of collector.result().images) {
      const src = imageUrl(image.path, version);
      if (src) picture(t, person, version, `${image.path}@${version}`, src, plain(image.caption), true);
    }
  };
  const sent = (t: number, seq: number, blocks: unknown): void => {
    facts.push({ k: 'you', t, who });
    if (!Array.isArray(blocks)) return;
    blocks.forEach((block, i) => {
      const src = eventImage(block, sessionId);
      if (src) picture(t, 'you', `sent:${seq}`, `sent:${seq}:${i}`, src, '', true);
    });
  };

  function read({ type, data, timestamp: t, seq }: SessionEvent): void {
    const parent = (data as { parentToolUseId?: string | null } | undefined)?.parentToolUseId;
    const person = parent ? helper(parent) : who;
    switch (type as string) {
      case 'content': {
        const blocks = (data as ContentData).blocks ?? [];
        if (blocks.length === 0) return;
        turn(t, person, true);
        let wrote = false;
        for (const block of blocks) {
          if (block.type === 'tool_use') {
            steps.set(block.id, person);
            facts.push({ k: 'act', t, who: person, id: block.id, kinds: toolKinds(block.name, block.input) });
          } else if (block.type === 'text' && block.text) {
            wrote = true;
            if (!parent) prose += block.text;
          }
        }
        if (wrote) facts.push({ k: 'say', t, who: person });
        return;
      }
      case 'result':
        for (const block of (data as ResultData).blocks ?? []) {
          const taker = steps.get(block.tool_use_id);
          if (!taker) continue;
          steps.delete(block.tool_use_id);
          facts.push({ k: 'done', t, who: taker, id: block.tool_use_id });
          if (Array.isArray(block.content)) {
            block.content.forEach((part, i) => {
              const src = eventImage(part, sessionId);
              if (src) picture(t, taker, `${sessionId}:${seq}`, `${sessionId}:${seq}:${i}`, src, '', false);
            });
          }
        }
        // A subagent that ran inside the call is finished once the call returns; a background one goes on.
        settle(t);
        return;
      case 'input:sent': {
        const input = data as { text?: string; source?: string; blocks?: unknown };
        prose = '';
        turn(t, who, true);
        const typed = (input.source === undefined || input.source === 'user') && !isWorkerInput(stripContextRestore(input.text ?? ''));
        // A project's own `user:sent` says when its user wrote, and an agent's message arrives as an input too.
        if (typed && !agentWrote) sent(t, seq, input.blocks);
        agentWrote = false;
        return;
      }
      case 'input:queued': {
        const queued = data as InboxQueuedData;
        if (queued.source === 'user') sent(t, seq, queued.blocks);
        else agentWrote = true;
        return;
      }
      case USER_SENT_EVENT:
        facts.push({ k: 'you', t, who });
        return;
      case 'turn:end':
      case 'run:end':
      case 'run:error':
        if (prose) {
          shown(t, who, prose, `h-${seq}`);
          if (main && type === 'turn:end') facts.push({ k: 'replied', t, who });
          prose = '';
        }
        turn(t, who, false);
        if (type !== 'turn:end') {
          for (const person of [...open]) turn(t, person, false);
          tasks.clear();
          steps.clear();
          facts.push({ k: 'wait', t, who, n: 0 });
        }
        return;
      case 'task:started': {
        const task = data as TaskStartedData;
        if (!origins.has(task.taskId)) origins.set(task.taskId, task.toolUseId);
        tasks.set(task.taskId, origins.get(task.taskId)!);
        facts.push({ k: 'wait', t, who, n: tasks.size });
        return;
      }
      case 'task:updated':
      case 'task:notification': {
        const status = (data as TaskUpdatedData).patch?.status;
        if (type === 'task:updated' && (status === undefined || status === 'running')) return;
        if (!tasks.delete((data as TaskNotificationData).taskId)) return;
        settle(t);
        facts.push({ k: 'wait', t, who, n: tasks.size });
        return;
      }
      default:
        if (main) readProject(type, data, t, seq);
    }
  }

  function readProject(type: string, data: unknown, t: number, seq: number): void {
    if (type === 'worker:started' || type === 'worker:reassigned') {
      const { worker, thread, task } = data as WorkerStartedData;
      facts.push({ k: 'task', t, who: worker, piece: typeof thread === 'number' ? threadPiece(thread) : null, text: plain(task), moved: type === 'worker:reassigned' });
    } else if (type === 'worker:reported') {
      const { worker, text } = data as WorkerReportedData;
      facts.push({ k: 'reported', t, who: worker }, { k: 'on', t, who, worker });
      shown(t, worker, text ?? '', `h-${seq}`);
    } else if (type === PROJECT_NOTED_EVENT) {
      const note = data as ProjectNotedData;
      const piece = note.kind === 'open' ? threadPiece(seq) : typeof note.ref === 'number' ? threadPiece(note.ref) : null;
      if (note.kind === 'open' && piece) facts.push({ k: 'opened', t, who, piece, name: plain(note.name ?? note.text), about: plain(note.text), next: plain(note.nextAction) });
      if (note.kind === 'close' && piece) facts.push({ k: 'closed', t, who, piece });
      else if (piece && ['open', 'update', 'priority', 'now'].includes(note.kind)) facts.push({ k: 'on', t, who, piece });
      if (note.kind === 'now' && note.text) facts.push({ k: 'now', t, who, text: plain(note.text) });
    }
  }

  return (events) => {
    facts = [];
    for (const event of events) {
      if (event.seq <= last) continue;
      last = event.seq;
      read(event);
    }
    return facts;
  };
}
