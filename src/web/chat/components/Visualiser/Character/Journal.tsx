/**
 * What somebody has worked on and learned, as pages of a journal. It opens on
 * the thing they did that there was something to say about last (Story.tsx),
 * or with none on the work they are on in a picture of where they are. Every
 * line opens its own page.
 */
import { type JSX, type ReactNode, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { CharacterItem, Experience } from '@/types/character';
import { JournalSky } from './JournalSky';
import './journal.css';

/** Longer than a finding on its own, so with no gist it is read as the paragraph it is. */
const isLong = ({ gist, text }: CharacterItem): boolean => !gist && text.length > 140;
/** The start of a list, so that what is under it is in reach. The rest is a tap away. */
const FIRST = 3;

/** What the words after it are, for a line that would otherwise only look different from the one over it. */
export const Lead = ({ children }: { children: string }): JSX.Element => <span className="sheet-lead">{children}: </span>;
/** What a finding rests on, or what it was never tried on. */
export const Caveat = ({ children }: { children: string }): JSX.Element => <><Lead>Caveat</Lead>{children}</>;

export const workKey = ({ conversationId, messageId, from }: Experience): string => `work:${conversationId}:${messageId ?? 'start'}:${from}`;
/** What to call the work somebody is on, by what they are. */
export const NOW: Record<Experience['role'], string> = { worker: 'Current assignment', coordinator: 'Current project', solo: 'Current work' };
export const titleOf = ({ title }: Experience): string => title ?? 'Untitled session';
export const learnedBy = (name: string, notes: readonly CharacterItem[]): string => (notes.every(isLong) ? `${name}’s ${notes.length === 1 ? 'note' : 'notes'}` : `What ${name} learned`);

interface Opens { show: (id: string) => void }
export interface FindingsProps extends Opens {
  notes: readonly CharacterItem[];
  gone: ReadonlySet<string>;
  /** In the place of one that has just been forgotten. */
  forgotten: (note: CharacterItem) => JSX.Element;
  /** Says which work each is from, where nothing else on the page does. */
  sourced?: boolean;
}
export const Findings = ({ notes, show, gone, forgotten, sourced }: FindingsProps): JSX.Element => (
  <ul>{notes.map((note) => (gone.has(note.id) ? forgotten(note) : (
    <li key={note.id}><button type="button" className="journal-row journal-finding" data-opens={note.id} onClick={() => show(note.id)}>
      <span>
        <span className="journal-lines" data-long={isLong(note) || undefined}>{note.gist?.text ?? note.text}</span>
        {isLong(note) && <small className="journal-whole">Read the whole note</small>}
        {note.gist?.limit && <small><Caveat>{note.gist.limit}</Caveat></small>}
        {note.state === 'missing' ? <small className="sheet-missing">The file is gone</small> : note.state === 'changed' && <small className="sheet-missing">The file has changed since</small>}
        {sourced && note.on?.title && <small>From {note.on.title}</small>}
      </span>
      <ChevronRight size={17} aria-hidden />
    </button></li>
  )))}</ul>
);

const Jobs = ({ work, show, about }: Opens & { work: readonly Experience[]; about: (work: Experience) => string | null }): JSX.Element => (
  <ul>{work.map((each) => {
    const key = workKey(each), more = about(each);
    return (
      <li key={key}><button type="button" className="journal-row journal-job" data-opens={key} onClick={() => show(key)}>
        <span><span className="journal-lines">{titleOf(each)}</span>{more && <small>{more}</small>}</span>
        <ChevronRight size={17} aria-hidden />
      </button></li>
    );
  })}</ul>
);

const More = ({ count, what = '', onMore }: { count: number; what?: string; onMore: () => void }): JSX.Element | null =>
  (count > 0 ? <button type="button" className="sheet-rest" onClick={onMore}>Show {count} more{what}</button> : null);

/** What is worth remembering of them, as it goes on the page (Story.tsx). `told` is the work it is of, which isn't listed a second time. */
export interface Told { opening: ReactNode; habits: ReactNode; earlier: ReactNode; told: ReadonlySet<string> }

export interface JournalProps extends Omit<FindingsProps, 'notes' | 'sourced'> {
  name: string;
  story: Told;
  moon: boolean;
  work: readonly Experience[];
  /** What the session it is read from is on. */
  here?: Experience;
  /** How that stands. */
  status: ReactNode;
  learned: readonly CharacterItem[];
  /** What each piece of work taught them, where there is no doubt which it was. */
  taught: ReadonlyMap<Experience, readonly CharacterItem[]>;
  /** How many of each haven't been asked for yet. */
  unread: { work: number; notes: number };
  onMoreWork: () => void;
  onMoreNotes: () => void;
}

export function Journal({ name, story: { opening, habits, earlier: before, told }, moon, work, here, status, learned, taught, unread, onMoreWork, onMoreNotes, ...opens }: JournalProps): JSX.Element {
  const { show, gone } = opens, [allWork, setAllWork] = useState(false), [allNotes, setAllNotes] = useState(false);
  const known = (each: Experience): CharacterItem[] => (taught.get(each) ?? []).filter(({ id }) => !gone.has(id));
  const about = (each: Experience): string | null => {
    const notes = known(each), one = notes.length === 1, word = notes.every(({ kind }) => kind === 'finding') ? 'finding' : 'note';
    return notes.length === 0 ? null : unread.notes > 0 ? 'View notes' : `${notes.length} ${word}${one ? '' : 's'}`;
  };
  // A coordinator has threads open beside the project itself.
  const open = work.filter((each) => each !== here && each.current), earlier = work.filter((each) => each !== here && !each.current && !told.has(workKey(each)));
  // With something to open on, what the work taught them is on the page of that work, and isn't said twice here.
  const own = here && taught.get(here), top = opening ? undefined : (own ?? learned)[0], more = own ? known(here).filter((note) => note !== top).length : 0;
  const others = learned.filter((note) => note !== top && ![...taught.values()].some((notes) => notes.includes(note)));
  const past = allWork ? earlier : earlier.slice(0, FIRST), rest = allNotes ? others : others.slice(0, FIRST);
  return (
    <div className="journal">
      {here && opening && (
        <section className="journal-here">
          <button type="button" className="journal-row" data-opens={workKey(here)} onClick={() => show(workKey(here))}>
            <span><small>{NOW[here.role]}</small><b className="journal-lines">{titleOf(here)}</b>{about(here) && <small>{about(here)}</small>}</span>
            <ChevronRight size={17} aria-hidden />
          </button>
          {status}
        </section>
      )}
      {opening}
      {here && !opening && (
        <section className="journal-now">
          <button type="button" className="journal-page" data-opens={workKey(here)} onClick={() => show(workKey(here))}>
            <JournalSky moon={moon} />
            <span>{NOW[here.role]}<ChevronRight size={16} aria-hidden /></span>
            <strong className="journal-lines">{titleOf(here)}</strong>
          </button>
          {status}
        </section>
      )}
      {habits}
      {before}
      {top && (
        <section className="journal-top">
          <h3>{own ? learnedBy(name, [top]) : 'Latest note'}</h3>
          <Findings {...opens} notes={[top]} sourced={!own} />
          {more > 0 && <button type="button" className="sheet-rest" onClick={() => show(workKey(here!))}>{more} more from this work</button>}
        </section>
      )}
      {open.length > 0 && <section><h3>In progress</h3><Jobs work={open} {...{ show, about }} /></section>}
      {(earlier.length > 0 || unread.work > 0) && (
        <section>
          <h3>{before ? 'Other work' : 'Earlier work'}</h3>
          <Jobs work={past} {...{ show, about }} />
          <More count={earlier.length - past.length + unread.work} onMore={() => { setAllWork(true); if (past.length === earlier.length) onMoreWork(); }} />
        </section>
      )}
      {(others.length > 0 || unread.notes > 0) && (
        <section>
          <h3>Other notes</h3>
          <Findings {...opens} notes={rest} sourced />
          <More count={others.length - rest.length + unread.notes} what=" notes" onMore={() => { setAllNotes(true); if (rest.length === others.length) onMoreNotes(); }} />
        </section>
      )}
    </div>
  );
}
