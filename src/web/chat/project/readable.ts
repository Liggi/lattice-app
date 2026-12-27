/**
 * A line's words with the sessions in them called by what they are doing.
 * Agents name each other by id ("Waiting on conv-tides-000001 to finish"), in
 * reports and in the summaries made from them. The panel's wait lines resolve
 * those too (`InsightsPanel/WaitText`), with a link for each; here the whole
 * line is one button, so a session is only words and its task is given in full.
 */
import { useMemo } from 'react';
import type { WorkerCardState } from '@/types/worker-events';
import { phraseStart, workerFor } from '../components/InsightsPanel/WaitText';
import { useSenderIdentities, type SenderIdentity } from '../components/shared/sender-names';
import { withoutCommits } from './commits';
import type { Line } from './history';

export interface Names {
  workers: readonly Pick<WorkerCardState, 'worker' | 'task'>[];
  coordinator: string;
  /** The other sessions that have written to this project, which its lines name already. */
  senders: Readonly<Record<string, SenderIdentity>>;
}

/** A session's id, or the start of one. One inside a path or an address is part of that. */
const ID = /(?<![A-Za-z0-9_-]|(?<!conv-[A-Za-z0-9_-]{12})\/)conv-[A-Za-z0-9_-]{4,12}(?![A-Za-z0-9_-]|\/(?!conv-))/g;
const WHOLE = 'conv-'.length + 12;

/** Whose words a line has: the user's own, with a few of ours around them, are left as they are. */
const USERS: ReadonlySet<Line['kind']> = new Set(['you', 'answer', 'closed']);

export function readable(text: string, { workers, coordinator, senders }: Names): string {
  let said = '', last = 0;
  for (const match of text.matchAll(ID)) {
    const [id] = match, end = match.index + id.length;
    const worker = workerFor(id, workers);
    // Too short to be an id, and nobody's: some other word.
    if (!worker && id.length < WHOLE) continue;
    const given = worker ? worker.task : senders[id]?.name;
    // A task can itself be to carry on from a session, by its id.
    const name = given && given.search(ID) < 0 ? given : null;

    const bracketed = text[match.index - 1] === '(' && text[end] === ')';
    const before = text.slice(last, bracketed ? match.index - 1 : match.index), words = before.trimEnd();
    // "the marker worker (conv-…)": the words already name it.
    if (bracketed && (phraseStart(words) >= 0 || (name && words.endsWith(name)))) {
      said += words;
      last = end + 1;
      continue;
    }
    said += before + (bracketed ? '(' : '');
    if (id === coordinator) said += /\bthe coordinator\s*$/i.test(said) ? '' : 'the coordinator';
    else if (name) said += `“${name}”`;
    // "the worker conv-…" is only "the worker" when nothing says which.
    else if (/\b(?:worker|session|coordinator)\s+$/i.test(said)) said = said.trimEnd();
    else said += worker ? 'another worker' : 'another session';
    last = end;
  }
  said += text.slice(last);
  return last > 0 && said[0] !== text[0] ? said[0].toUpperCase() + said.slice(1) : said;
}

/** What a line says: the user's words as they are, and an agent's without the codes in them. */
export function lineText({ kind, text }: Pick<Line, 'kind' | 'text'>, names: Names): string {
  return USERS.has(kind) ? text : withoutCommits(readable(text, names));
}

export function useReadable(workers: Names['workers'], coordinator: string): { of: (text: string) => string; line: (line: Line) => string } {
  const senders = useSenderIdentities();
  return useMemo(() => {
    const names = { workers, coordinator, senders };
    return { of: (text) => withoutCommits(readable(text, names)), line: (line) => lineText(line, names) };
  }, [workers, coordinator, senders]);
}
