/**
 * What somebody who leads a project did with each chance their work gave
 * them: a report that reached them, a message they wrote to a worker, work
 * they handed out. A trait of theirs (`LEADS_BY`) is how often they did one
 * thing out of the chances they had to, so a big project earns no more than a
 * small one. Each says only what the log shows, and not why or how it went.
 */
import type { RawEvent } from '../../session-history/types.js';
import type { LeadsBy } from '../../types/character.js';
import { SERVER_NOTE_END, WORKER_REPORT_INPUT_PREFIX } from '../../types/worker-events.js';
import { pastOptions, programOf, shellCommands, type ShellCommand } from '../../utils/shell-commands.js';
import { ITEM_HEADER } from '../insights/human-input.js';

export interface Chance {
  trait: LeadsBy;
  did: boolean;
  /** The event it can be seen at. */
  seq: number;
  /** The thread it was about, or the worker when it was on none. */
  about: string;
}
type Event = Pick<RawEvent, 'type' | 'data' | 'seq'>;
/** Whoever works for them, by what each is on, and where a report of theirs is that hasn't reached whoever leads. */
export type Team = Map<string, { about: string; report: number | null }>;

const aboutOf = (worker: string, thread: unknown): string => (typeof thread === 'number' ? `#${thread}` : worker);
export const TEAM_EVENTS = ['worker:started', 'worker:reassigned', 'worker:reported', 'worker:moved'] as const;

/** Opening something to read it. Putting a commit somewhere, or naming a file in a note, isn't that. */
const READS = /^(?:cat|head|tail|less|bat|nl|rg|e?grep|jq|diff)$/, GIT_READS = /^(?:show|diff|log|blame)$/;
function opened({ words, ...rest }: ShellCommand): string[] {
  const command = { words, ...rest }, program = programOf(command), git = pastOptions(words, 1, '-C -c --git-dir --work-tree');
  if (program === 'git') return GIT_READS.test(words[git] ?? '') ? words.slice(git + 1) : [];
  return READS.test(program) || (program === 'sed' && !words.some((word) => /^(?:-[a-zA-Z]*i|--in-place)/.test(word))) ? words.slice(1) : [];
}
const lastPart = (path: string): string => path.split('/').pop()!;
/** Every file and commit in some words. A run of digits alone is a date or a count. */
const namesIn = (text: string): Set<string> => new Set([...text.matchAll(/[\w.@~/-]*[\w-]{2}\.[a-zA-Z]\w{0,4}\b|\b(?=\d*[a-f])(?=[a-f]*\d)[0-9a-f]{7,40}\b/g)].map(([name]) => lastPart(name)));

/** Every chance in one turn, in order. `team` is as it was before the turn, and is brought up to date. */
export function chancesIn(events: readonly Event[], team: Team): Chance[] {
  const found: Chance[] = [], seen: { names: Set<string>; chance: Chance }[] = [];
  const note = (trait: LeadsBy, did: boolean, seq: number, about: string): Chance => { const chance = { trait, did, seq, about }; found.push(chance); return chance; };
  const look = (names: readonly string[]): void => { for (const each of seen) if (!each.chance.did && names.some((name) => name.split(/\.{2,3}|:|\s/).some((part) => each.names.has(lastPart(part))))) each.chance.did = true; };
  for (const { type, data, seq } of events) {
    const given = (data ?? {}) as Record<string, unknown>, worker = String(given.worker), member = team.get(worker);
    switch (type as string) {
      case 'input:sent':
        // What the server says first is followed by the first of them on the very next line.
        for (const item of `\n\n${String(given.text)}`.replaceAll(`${SERVER_NOTE_END}\n`, `${SERVER_NOTE_END}\n\n`).split(ITEM_HEADER)) {
          const from = item.startsWith(WORKER_REPORT_INPUT_PREFIX) ? /conv-[\w-]+/.exec(item)?.[0] : undefined, whose = from === undefined ? undefined : team.get(from), names = namesIn(item);
          // One that names nothing leaves nothing to open.
          if (whose && whose.report !== null && names.size > 0) seen.push({ names, chance: note('discerning', false, whose.report, whose.about) });
          if (whose) whose.report = null;
        }
        break;
      case 'content': {
        if (given.parentToolUseId) break;
        for (const block of (given.blocks ?? []) as { type?: string; name?: string; input?: Record<string, unknown> }[]) {
          if (block.type !== 'tool_use') continue;
          const { command, file_path, path } = block.input ?? {};
          if (block.name === 'Read' || /^view_?image$/i.test(block.name ?? '')) look([String(file_path ?? path ?? '')]);
          if (typeof command === 'string') for (const each of shellCommands(command)) look(opened(each));
        }
        break;
      }
      case 'worker:started': case 'worker:reassigned': {
        const about = aboutOf(worker, given.thread), again = type === 'worker:reassigned';
        // Moved here from another project, or the same work on another thread, isn't work handed out.
        if (team.size > 0 && !given.movedFrom && !(again && given.task === given.previousTask)) note('steady', again, seq, about);
        team.set(worker, { about, report: member?.report ?? null });
        break;
      }
      case 'worker:answered':
        if (member && team.size > 1) note('connecting', [...team.keys()].some((other) => other !== worker && String(given.text).includes(other)), seq, member.about);
        break;
      case 'worker:reported':
        if (member && !given.quietRepeat) member.report = seq;
        break;
      case 'worker:moved': team.delete(worker); break;
    }
  }
  return found;
}
