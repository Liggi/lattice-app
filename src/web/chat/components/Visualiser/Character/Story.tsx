/**
 * What is worth remembering of somebody's work: one thing they did, drawn on
 * the evening it was reported, what came of it and who by, and what they have
 * chosen to do on more than one piece of work. Everything on it opens to the
 * words it rests on.
 */
import { type JSX, type ReactNode, useLayoutEffect, useRef } from 'react';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import type { ItemSource } from '@/types/character';
import type { JournalAfter, JournalEntry, JournalHabit, JournalPerson, JournalWork, Quote } from '@/types/journal';
import { drawnAs } from '@/utils/cast';
import { Face } from './Face';
import { Caveat } from './Journal';
import { drawPicture, HEIGHT, WIDTH } from './journal-pictures';
import { hasMark, TraitMark } from './TraitMark';
import './story.css';

export const first = (name: string): string => name.split(' ')[0];
const sameDay = (one: number, other: number): boolean => new Date(one).toDateString() === new Date(other).toDateString();
/** The time today, and the day before that. */
export const stamp = (at: number): string => (sameDay(at, Date.now()) ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }));

/** What a line about something later is headed with. Whoever took it on from them is the heading. */
const HEADED_BY: Readonly<Record<Exclude<JournalAfter['kind'], 'carried-on'>, string>> = { live: 'Now live', 'followed-up': 'Taken further', 'used-again': 'Used again', replaced: 'Replaced' };
export const headOf = ({ kind, who }: JournalAfter, of: string): string => (kind === 'carried-on' ? who.name
  : who.characterId === of ? HEADED_BY[kind] ?? 'Later'
  : kind === 'live' ? `Put live by ${who.name}` : kind === 'replaced' ? `Replaced by ${who.name}` : HEADED_BY[kind] ?? who.name);

export interface Shows { show: (id: string) => void }
type Visits = (person: JournalPerson, entryId: string | null) => void;
export type LinkTo = (to: { conversationId: string; at: ItemSource; className: string; children: ReactNode }) => JSX.Element;

const Head = ({ at, children }: { at: number; children: string }): JSX.Element => (
  <span className="story-title"><time dateTime={new Date(at).toISOString()}>{stamp(at)}</time><b>{children}</b><ChevronRight size={15} aria-hidden /></span>
);

function Picture({ entry: { picture, settled }, moon }: { entry: JournalEntry; moon: boolean }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { drawPicture(canvas.current!.getContext('2d')!, picture, settled, moon); }, [picture, settled, moon]);
  return <canvas ref={canvas} className="story-picture" data-picture={picture ?? undefined} width={WIDTH} height={HEIGHT} aria-hidden />;
}

const FaceOf = ({ who, moon }: { who: JournalPerson; moon: boolean }): JSX.Element | null =>
  (who.look === null ? null : <span className="story-face"><Face look={drawnAs({ look: who.look, figure: who.figure })} moon={moon} scale={1} /></span>);

/** What came later, in the order it came. `of` is whose page it is on: they are not drawn on their own. */
const After = ({ entry, of, moon, show }: Shows & { entry: JournalEntry; of: string; moon: boolean }): JSX.Element => (
  <ul className="story-after">{entry.after.map((after) => (
    <li key={after.id}><button type="button" data-kind={after.kind} data-opens={after.id} onClick={() => show(after.id)}>
      {after.who.characterId !== of && <FaceOf who={after.who} moon={moon} />}
      <span><Head at={after.at}>{headOf(after, of)}</Head>{after.line}</span>
    </button></li>
  ))}</ul>
);

/** The one there was something to say about last, with a picture of it. */
export const Opening = ({ entry, of, moon, show }: Shows & { entry: JournalEntry; of: string; moon: boolean }): JSX.Element => (
  <section className="story-lead">
    <button type="button" className="story-page" data-opens={entry.id} onClick={() => show(entry.id)}>
      <Picture entry={entry} moon={moon} />
      <Head at={entry.at}>{entry.title}</Head>
      <strong>{entry.line}</strong>
    </button>
    {entry.limit && <p className="story-limit"><Caveat>{entry.limit}</Caveat></p>}
    {entry.after.length > 0 && <After {...{ entry, of, moon, show }} />}
  </section>
);

export const Habits = ({ name, habits, show, gone, forgotten }: Shows & { name: string; habits: readonly JournalHabit[]; gone: ReadonlySet<string>; forgotten: (id: string) => JSX.Element }): JSX.Element => (
  <ul className="story-habits" aria-label={`What ${name} keeps doing`}>{habits.map(({ id, word, mark, because }) => (gone.has(id) ? forgotten(id) : (
    <li key={id}><button type="button" data-opens={id} onClick={() => show(id)}>
      {hasMark(mark) && <TraitMark trait={mark} />}
      <span><strong>{word}</strong><small>{because}</small></span>
      <ChevronRight size={17} aria-hidden />
    </button></li>
  )))}</ul>
);

export const EntryRow = ({ entry, of, show }: Shows & { entry: JournalEntry; of: string }): JSX.Element => {
  const last = entry.after.at(-1);
  return (
    <li><button type="button" className="journal-row" data-opens={entry.id} onClick={() => show(entry.id)}>
      <span>
        {entry.short || entry.line}
        {last && <small>{last.kind === 'carried-on' ? `${last.who.name} carried it on` : headOf(last, of)}, {stamp(last.at)}</small>}
      </span>
      <ChevronRight size={17} aria-hidden />
    </button></li>
  );
};

/** Word for word, with who wrote it and the way to where they did. */
const Said = ({ quote: { text, by, at, source }, link }: { quote: Quote; link: LinkTo }): JSX.Element => (
  <figure className="story-said">
    <blockquote>{text}</blockquote>
    <figcaption><span>{by}, {stamp(at)}</span>{link({ conversationId: source.conversationId, at: source, className: 'sheet-source', children: <>View source<ArrowUpRight size={15} aria-hidden /></> })}</figcaption>
  </figure>
);

/** Something from their journal that shows a trait of theirs. */
export const Example = ({ entry: { id, line, limit, quote }, name, show, link }: Shows & { entry: JournalEntry; name: string; link: LinkTo }): JSX.Element => (
  <section className="trait-example">
    <h3>From {first(name)}’s journal</h3>
    <button type="button" className="journal-row" data-opens={id} onClick={() => show(id)}><span>{line}</span><ChevronRight size={17} aria-hidden /></button>
    {limit && <p className="story-limit"><Caveat>{limit}</Caveat></p>}
    <Said quote={quote} link={link} />
  </section>
);

interface Reading {
  moon: boolean;
  link: LinkTo;
  /** Where they are read about, for those who can be. */
  onVisit?: Visits;
  /** The page of an assignment, or its title alone. */
  work: (work: JournalWork) => JSX.Element;
}

const Visit = ({ who, entryId, moon, onVisit, children }: Pick<Reading, 'moon' | 'onVisit'> & { who: JournalPerson; entryId: string | null; children: ReactNode }): JSX.Element => {
  const inside = <><FaceOf who={who} moon={moon} /><span>{children}</span></>;
  return onVisit ? <button type="button" className="story-visit" data-opens={`visit:${who.characterId}`} onClick={() => onVisit(who, entryId)}>{inside}<ChevronRight size={17} aria-hidden /></button> : <p className="story-visit">{inside}</p>;
};

/** One of them, opened over the sheet. */
export const EntryPage = ({ entry, of, notes, show, ...reading }: Reading & Shows & { entry: JournalEntry; of: string; notes: ReactNode }): JSX.Element => (
  <div className="journal-reader">
    <p>{entry.title}, {stamp(entry.at)}</p>
    <h2>{entry.line}</h2>
    {entry.limit && <p className="story-limit"><Caveat>{entry.limit}</Caveat></p>}
    <Said quote={entry.quote} link={reading.link} />
    {entry.from.length > 0 && <section><h3>First noticed by</h3>{entry.from.map(({ who, entryId, line }) => <Visit key={entryId} {...{ who, entryId }} {...reading}><b>{who.name}</b><small>{line}</small></Visit>)}</section>}
    {entry.after.length > 0 && <section className="story-later"><h3>What came of it</h3><After {...{ entry, of, show }} moon={reading.moon} /></section>}
    {notes}
    <section><h3>Assignment</h3>{reading.work(entry.work)}</section>
  </div>
);

/** What came later of one, in the words of whoever did it. */
export const AfterPage = ({ after, of, ...reading }: Reading & { after: JournalAfter; of: string }): JSX.Element => {
  const { who, entryId, line, quote, work, at } = after, other = who.characterId !== of;
  return (
    <div className="journal-reader">
      <p>{headOf(after, of)}, {stamp(at)}</p>
      <h2>{line}</h2>
      <Said quote={quote} link={reading.link} />
      {other && <Visit {...{ who, entryId }} {...reading}>{after.kind === 'carried-on' ? `${first(who.name)}’s journal` : who.name}</Visit>}
      <section><h3>{other ? `${first(who.name)}’s assignment` : 'Assignment'}</h3>{reading.work(work)}</section>
    </div>
  );
};

/** Why a word is said of them: each time they did it, by the work it was on. */
export const HabitPage = ({ habit: { word, mark, because, moments }, link, work, children }: Pick<Reading, 'link' | 'work'> & { habit: JournalHabit; children: ReactNode }): JSX.Element => (
  <div className="journal-reader">
    <h2 className="sheet-trait">{hasMark(mark) && <TraitMark trait={mark} />}{word}</h2>
    <p className="story-because">{because}</p>
    {moments.map((moment) => (
      <section key={`${moment.work.conversationId}:${moment.work.messageId}:${moment.at}`}>
        <p>{moment.did}</p>
        <Said quote={moment.quote} link={link} />
        {work(moment.work)}
      </section>
    ))}
    {children}
  </div>
);
