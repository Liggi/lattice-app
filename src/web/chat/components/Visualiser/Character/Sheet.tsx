/**
 * Who somebody is: their name and face, what there is to remember of their work and
 * what came of it, what they have worked on, and what they have learned. It is the same for whoever
 * leads a project, those who work for it and a solo session, from their first
 * day. One trait or one thing learned opens over it, with what the user can do
 * about it. The scene, the letter and the draft stay as they were.
 */
import { type JSX, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, MessageSquareText, X } from 'lucide-react';
import type { CharacterBook, CharacterItem, Experience, ItemMaterial, ItemScope, ItemSource, PersonBrief, Trait, TraitDetail } from '@/types/character';
import type { JournalHabit, JournalPerson, JournalWork } from '@/types/journal';
import { drawnAs } from '@/utils/cast';
import { api, ApiRequestError } from '../../../services/api';
import { messageHref, type MessageTarget, useMessageJump } from '../../ConversationView/message-jump';
import { ViewableImage } from '../../MessageList/ImageViewer';
import { localImageUrl, markdownComponents } from '../../MessageList/MessageItem';
import { PageMode } from '../../CodeHighlight/page-mode';
import { useToast } from '../../Toast/Toast';
import { keepBook, lastBook, readBook } from './books';
import { Face } from './Face';
import { TraitMark } from './TraitMark';
import { Portrait } from './Portrait';
import { Caveat, Findings, Journal, Lead, learnedBy, NOW, titleOf, workKey } from './Journal';
import { AfterPage, EntryPage, EntryRow, Example, first, HabitPage, Habits, type LinkTo, Opening } from './Story';
import './sheet.css';

export const TRAIT_WORDS: Record<Trait, string> = {
  meticulous: 'Meticulous', observant: 'Observant', persistent: 'Persistent', resourceful: 'Resourceful',
  collaborative: 'Collaborative', inquisitive: 'Inquisitive', 'self-critical': 'Self-critical',
  methodical: 'Methodical', practical: 'Practical', experimental: 'Experimental', tidy: 'Tidy', studious: 'Studious', protective: 'Protective', cautious: 'Cautious',
  concise: 'Concise', talkative: 'Talkative', illustrative: 'Illustrative', discerning: 'Discerning', 'hands-on': 'Hands-on',
  connecting: 'Connecting', steady: 'Steady',
};
/** What each is like to work beside, and no more than it is earned by (`DID` in ways-of-working.ts). */
const TRAIT_LINES: Record<Trait, string> = {
  meticulous: 'Goes back for one more look after the last change',
  observant: 'Takes a look at how it turned out with their own eyes',
  persistent: 'When a check fails, stays and has another go',
  resourceful: 'Knows where to look when they could use some help',
  collaborative: 'Drops a colleague a note about the work',
  inquisitive: 'Speaks up with a question along the way',
  'self-critical': 'Hands their own work to somebody else to pick holes in',
  methodical: 'Makes one change, checks it, then makes the next',
  practical: 'Has a go with the real thing after changing it',
  experimental: 'Knocks together a quick script to find something out',
  tidy: 'Sweeps up after themselves',
  studious: 'Reads the project’s own documents before changing anything',
  protective: 'Gives the tests some attention too when changing the code',
  cautious: 'Has a rehearsal first, or keeps a way back',
  concise: 'Says what changed in a few words, and stops there',
  talkative: 'Tells you what they’re up to as they go',
  illustrative: 'Shows you a picture as well as telling you',
  discerning: 'Reads the report, then goes to see for themselves',
  'hands-on': 'Rolls up their sleeves and changes the code themselves',
  connecting: 'Points one colleague towards another',
  steady: 'Goes back to somebody already on the team when there’s more to do',
};
/** A server from before there were more than seven has only the older field, and a later one may have some that this page has no word for. */
const traitsIn = (book: CharacterBook): TraitDetail[] => (book.knownForDetails ?? book.traitDetails).filter(({ trait }) => trait in TRAIT_WORDS);
/** Those there is room for on a card, in the order the sheet has them. What reading their work found they keep doing stands in place of what they earned, once there is any. */
export const cardTraits = ({ habits, knownFor, traits }: PersonBrief): Pick<JournalHabit, 'word' | 'mark'>[] =>
  (habits?.length ? habits : (knownFor ?? traits).filter((trait) => trait in TRAIT_WORDS).map((trait) => ({ word: TRAIT_WORDS[trait], mark: trait }))).slice(0, 3);
const SCOPE_WORDS: Record<ItemScope, string> = { project: 'This project only', repo: 'This repository', anywhere: 'Every project' };
/** The server puts something back for two minutes after it was forgotten. The offer ends a little before, so that taking it up always works. */
const UNDO_MS = 110_000;
/** By here the name at the head of the sheet is under the bar. */
const HEADED = 56;
/** What a page has under its last line (`.sheet-page`). */
const MARGIN = 24;

const day = (at: number): string => (new Date(at).toDateString() === new Date().toDateString() ? 'today' : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long', ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }));
const shortDay = (at: number): string => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const when = (at: number): string => (day(at) === 'today' ? 'today' : shortDay(at));

/** What is open over the sheet when it is nothing of theirs but what they are called. */
const NAME = 'name';
type Ids = ReadonlySet<string>;
/** `next` with whatever has just been forgotten still in its place, for as long as it can be put back. */
function withGone<T extends { id: string }>(next: readonly T[], before: readonly T[], gone: Ids): T[] {
  const all = [...next];
  before.forEach((each, i) => { if (gone.has(each.id) && !all.some(({ id }) => id === each.id)) all.splice(i, 0, each); });
  return all;
}
function merge(next: CharacterBook, before: CharacterBook | null, gone: Ids): CharacterBook {
  if (!before || !gone.size) return next;
  const journal = next.journal && { entries: withGone(next.journal.entries, before.journal?.entries ?? [], gone), habits: withGone(next.journal.habits, before.journal?.habits ?? [], gone) };
  return { ...next, journal, knownForDetails: withGone(traitsIn(next), traitsIn(before), gone), learned: { ...next.learned, entries: withGone(next.learned.entries, before.learned.entries, gone) } };
}

type Change = { text?: string; scope?: ItemScope; lasting?: boolean };
interface Doing {
  characterId: string;
  from: string;
  openedAt: number;
  change: (itemId: string, change: Change) => Promise<boolean>;
  forget: (id: string) => void;
}

/** Goes to a message: in this conversation as it is, and in another by its address. */
function To({ conversationId, at, from, className, children }: { conversationId: string; at: MessageTarget; from: string; className?: string; children: ReactNode }): JSX.Element {
  const { jumpToMessage } = useMessageJump(), { showToast } = useToast();
  if (conversationId !== from) return <Link className={className} to={messageHref(conversationId, at)}>{children}</Link>;
  return (
    <button type="button" className={className} onClick={() => void jumpToMessage(at).then((result) => {
      if (result === 'missing') showToast({ title: 'That message is no longer in this conversation', type: 'info' });
    })}>{children}</button>
  );
}

const Source = ({ sources: [source], from }: { sources: readonly ItemSource[]; from: string }): JSX.Element | null =>
  (source ? <To conversationId={source.conversationId} at={source} from={from}>See where this happened</To> : null);

/** The file, the picture or the page itself, as it is now. */
function Material({ item, doing: { characterId, from, openedAt } }: { item: CharacterItem; doing: Doing }): JSX.Element | null {
  const [material, setMaterial] = useState<ItemMaterial | 'failed' | null>(null);
  const { id, reference } = item, url = reference?.url;
  useEffect(() => {
    if (!reference || url) return;
    let here = true;
    api.getItemMaterial(characterId, from, id).then((next) => { if (here) setMaterial(next); }, () => { if (here) setMaterial('failed'); });
    return () => { here = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId, from, id, url]);
  if (!reference) return null;
  if (url) return <a className="sheet-link" href={url} target="_blank" rel="noreferrer">{reference.title}</a>;
  if (material === null) return <div className="sheet-material sheet-quiet">Opening {reference.title}</div>;
  if (material === 'failed') return <div className="sheet-material sheet-quiet">{reference.title} couldn’t be opened</div>;
  const { state, text, names, reference: { path, title, image } } = material;
  if (state === 'missing') return <div className="sheet-material sheet-missing">{title} is no longer there</div>;
  const src = image && path ? localImageUrl(path, String(material.modifiedAt ?? openedAt)) : undefined;
  return (
    <figure className="sheet-material">
      {src ? <ViewableImage src={src} alt={title}><img src={src} alt={title} /></ViewableImage>
        : text !== undefined ? <div className="sheet-text">{/\.mdx?$/i.test(path ?? '') ? <div className="prose text-sm"><ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{text}</ReactMarkdown></div> : <pre>{text}</pre>}</div>
        : names && <ul className="sheet-names">{names.map((name) => <li key={name}>{name}</li>)}</ul>}
      <figcaption>{title}{material.modifiedAt !== null && `, last changed ${day(material.modifiedAt)}`}</figcaption>
    </figure>
  );
}

/** Its words, to put right. */
function Correct({ text, label = 'What it should say', onSave, onLeave }: { text: string; label?: string; onSave: (text: string) => Promise<boolean>; onLeave: () => void }): JSX.Element {
  const [words, setWords] = useState(text), [saving, setSaving] = useState(false), box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const it = box.current!; it.style.height = '0'; it.style.height = `${it.scrollHeight + 2}px`; }, [words]);
  useLayoutEffect(() => {
    const it = box.current!, sheet = it.closest<HTMLElement>('[role=dialog]');
    it.focus();
    it.setSelectionRange(it.value.length, it.value.length);
    // Left on nothing, the next Escape would go past the sheet.
    return () => sheet?.focus({ preventScroll: true });
  }, []);
  const save = (): void => {
    if (!words.trim() || saving) return;
    if (words.trim() === text) { onLeave(); return; }
    setSaving(true);
    void onSave(words.trim()).then((done) => { if (done) onLeave(); else setSaving(false); });
  };
  return (
    <form className="sheet-correct" onSubmit={(event) => { event.preventDefault(); save(); }} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onLeave(); }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); save(); }
    }}>
      <textarea ref={box} aria-label={label} value={words} onChange={(event) => setWords(event.target.value)} />
      <div className="sheet-does"><button type="submit" disabled={!words.trim() || saving}>Save</button><button type="button" onClick={onLeave}>Cancel</button></div>
    </form>
  );
}

/** The whole line opens the native picker. The menu can spell out what a choice would share. */
function Choice({ label, value, words, onChange, children }: {
  label: string; value: string; words: string; onChange?: (value: string) => void; children: ReactNode;
}): JSX.Element {
  return (
    <label className="sheet-choice">
      {label}
      <span aria-hidden={!!onChange}>{words}{onChange && <ChevronDown size={16} />}</span>
      {onChange && <select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>}
    </label>
  );
}

const ONCE = 'That task only', LASTING = 'Future work too';

function NoteSettings({ item, doing }: { item: CharacterItem; doing: Doing }): JSX.Element {
  const { id, home, kind, lasting, scope, othersSee } = item;
  const scopes = (['project', 'repo', 'anywhere'] as const).filter((each) => each !== 'anywhere' || each === scope);
  return (
    <div className="sheet-settings">
      {kind === 'preference' && <Choice label="Applies to" value={lasting ? 'on' : 'once'} words={lasting ? LASTING : ONCE}
        onChange={home ? (value) => void doing.change(id, { lasting: value === 'on' }) : undefined}>
        <option value="once">{ONCE}</option><option value="on">{LASTING}</option>
      </Choice>}
      <Choice label="Visible in" value={scope} words={SCOPE_WORDS[scope]}
        onChange={home ? (value) => void doing.change(id, { scope: value as ItemScope }) : undefined}>
        {scopes.map((each) => <option key={each} value={each}>{each === 'repo' && scope === 'project' ? 'Share the note text in this repository' : SCOPE_WORDS[each]}</option>)}
      </Choice>
      {othersSee !== 'nothing' && <small>{othersSee === 'name' ? 'Other projects get the file reference only' : othersSee === 'said' ? 'Other projects see only your words' : 'Other projects can read the note text'}</small>}
    </div>
  );
}

/** The summary is for the list. Here the person reads exactly what the agent kept. */
function Learned({ item, doing, name, session, onOpenChat }: { item: CharacterItem; doing: Doing; name: string; session: string; onOpenChat: () => void }): JSX.Element {
  const [correcting, setCorrecting] = useState(false);
  const { id, kind, text, gist, because, said, on, reference, sources, corrected, home, othersSee } = item;
  const title = on?.title ?? 'an untitled session';
  const work = on && (on.conversationId === session
    ? <button type="button" onClick={onOpenChat}>{title}</button>
    : <Link to={`/c/${encodeURIComponent(on.conversationId)}`}>{title}</Link>);
  const editable = home || othersSee === 'words';
  const source = (said ? sources.find((each) => each.byUser) : undefined) ?? sources[0];
  const jump = source && <To conversationId={source.conversationId} at={source} from={doing.from} className="sheet-source">
    {said && source.byUser ? 'View message' : 'View source'}<ArrowUpRight size={15} aria-hidden />
  </To>;
  const heading = {
    preference: corrected && !said ? `${name}’s note` : `What ${name} understood`,
    finding: `What ${name} found`,
    'ruled-out': `What ${name} ruled out`,
    reference: `${name}’s reference`,
    memory: `What ${name} remembers`,
  }[kind];

  if (correcting) return <><h2 className="sheet-told">Correct note</h2><Correct text={text} onSave={(words) => doing.change(id, { text: words })} onLeave={() => setCorrecting(false)} /></>;
  return (
    <article className="sheet-note">
      {said && <div className="sheet-quote">
        <div className="sheet-heading"><h2>You said</h2>{jump}</div>
        <blockquote>{said}</blockquote>
      </div>}
      {(text !== said || kind === 'ruled-out') && <div className="sheet-account">
        <div className="sheet-heading"><h2>{heading}</h2>{!said && jump}</div>
        {/* A shared file already names itself under its preview. */}
        {text !== said && text !== reference?.title && <p>{text}</p>}
      </div>}
      {gist?.limit && <p className="sheet-limit"><Caveat>{gist.limit}</Caveat></p>}
      {because && because !== text && because !== said && <p className="sheet-reason">{because}</p>}
      {reference && <Material item={item} doing={doing} />}
      <p className="sheet-from">
        {home ? <>Saved {day(item.learnedAt)}{work && <> in {work}</>}</> : 'Saved in another project'}
        {corrected && <span>You changed this</span>}
      </p>
      <NoteSettings item={item} doing={doing} />
      {editable ? <div className="sheet-does"><button type="button" onClick={() => setCorrecting(true)}>Correct note</button><button type="button" className="sheet-forget" onClick={() => doing.forget(id)}>Forget</button></div>
        : <p className="sheet-quiet">You can correct or forget this in the original project</p>}
    </article>
  );
}

/** Only what they kept is gone. An agent that reads the conversation again can still come across it there. */
const Gone = ({ onUndo, inChat }: { onUndo: () => void; inChat?: boolean }): JSX.Element => <li className="sheet-gone"><span>Forgotten{inChat && <small>The conversation it came from still has it</small>}</span><button type="button" onClick={onUndo}>Undo</button></li>;

/** When a piece of work was given or begun, and whether it still goes on. The current one says so in place of when. */
const begun = ({ role, from, current }: Experience): string => (current ? `In progress since ${when(from)}` : `${role === 'worker' ? 'Assigned' : 'Started'} ${when(from)}`);

/** What is open on a sheet, how it was got to, and how far down it is. */
export interface Place { open: string | null; trail: { top: number; id: string; parent: string | null }[]; top: number; focus: string; opener: Element | null }

export interface SheetProps {
  brief: PersonBrief;
  /** The one of their entries it was opened for. */
  opensAt?: string | null;
  /** Where it was left, when it is come back to. */
  place?: Place;
  /** Whose sheet this was opened from, and what had the focus before that. */
  back?: { name: string; go: () => void };
  opener?: Element | null;
  /** Opens the sheet of somebody named on it, at the entry this is about. */
  onVisit?: (person: JournalPerson, entryId: string | null, from: Place & { name: string }) => void;
  /** The conversation it is read from. */
  from: string;
  moon: boolean;
  onOpenChat: () => void;
  onClose: () => void;
  /** The session they are here as. */
  session: string;
  /** What they are doing now, for under what they are on. */
  progress: ReactNode;
  /** That they have reported, and nothing since. */
  reported?: boolean;
}

export function Sheet({ brief, from, moon, onOpenChat, onClose, session, progress, reported, opensAt = null, place, back: before, opener, onVisit }: SheetProps): JSX.Element {
  const { characterId } = brief;
  const [book, setBook] = useState(() => lastBook(characterId, from)), name = book?.name ?? brief.name;
  const [failed, setFailed] = useState(false);
  /** What has been asked for past the first of each list. */
  const [moreLearned, setMoreLearned] = useState<CharacterItem[]>([]), [extraWork, setMoreWork] = useState<Experience[]>([]);
  /** The trait, the piece of work or the thing learned that is open over it. */
  const [open, setOpen] = useState(place ? place.open : opensAt);
  const [gone, setGone] = useState<Ids>(new Set());
  /** Their name has gone by, and is in the bar instead. */
  const [past, setPast] = useState(false);
  const [more, setMore] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const goneNow = useRef(gone), root = useRef<HTMLElement>(null), page = useRef<HTMLDivElement>(null), timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const { showToast } = useToast();
  const [openedFrom] = useState(() => opener ?? document.activeElement);
  useEffect(() => {
    const it = root.current, running = timers.current;
    // Come back to, it already has what it was left from.
    if (!it?.contains(document.activeElement)) it?.focus({ preventScroll: true });
    return () => { running.forEach(clearTimeout); if (openedFrom instanceof HTMLElement && openedFrom.isConnected && (document.activeElement === document.body || it?.contains(document.activeElement))) openedFrom.focus({ preventScroll: true }); };
  }, [openedFrom]);

  const take = useCallback((next: CharacterBook) => { setFailed(false); keepBook(from, next); setBook((was) => merge(next, was, goneNow.current)); }, [from]);
  const markGone = (id: string, is: boolean): void => {
    const next = new Set(goneNow.current);
    if (is) next.add(id); else next.delete(id);
    goneNow.current = next;
    setGone(next);
  };
  const load = useCallback(() => { readBook(characterId, from).then(take, () => setFailed(true)); }, [characterId, from, take]);
  // Asked for again when something about them has changed while it is open.
  const version = JSON.stringify(brief);
  useEffect(load, [load, version]);

  // Each page is where it was left when what was open over it is closed: a finding goes back to the work it was opened from.
  const trail = useRef<Place['trail']>(place ? [...place.trail] : opensAt ? [{ top: 0, id: opensAt, parent: null }] : []);
  const left = useRef<{ top: number; id: string } | null>(place ? { top: place.top, id: place.focus } : null);
  const show = (id: string): void => { trail.current.push({ top: page.current!.scrollTop, id, parent: open }); setOpen(id); };
  const back = (): void => {
    const was = trail.current.pop();
    left.current = was ?? null;
    setOpen(was?.parent ?? null);
  };
  useLayoutEffect(() => {
    const it = page.current!, was = left.current;
    if (!was) { if (open) { it.scrollTop = 0; root.current!.focus({ preventScroll: true }); } return; }
    left.current = null;
    it.scrollTop = was.top;
    (it.querySelector<HTMLElement>(`[data-opens="${CSS.escape(was.id)}"]`) ?? root.current!).focus({ preventScroll: true });
  }, [open]);

  /** Whether anything but the margin is still below. */
  const lookBelow = useCallback((): void => { const it = page.current; if (it) setMore(it.scrollHeight - it.clientHeight - it.scrollTop > MARGIN); }, []);
  useLayoutEffect(() => {
    lookBelow();
    const seen = new ResizeObserver(lookBelow);
    for (const each of [page.current!, ...page.current!.children]) seen.observe(each);
    return () => seen.disconnect();
  });

  const couldNot = (title: string, why?: unknown): void => { showToast({ title, message: why instanceof ApiRequestError && ([400, 409].includes(why.status)) ? why.message : undefined, type: 'error' }); };
  const fetchLearned = async (offset: number, upTo: number): Promise<void> => {
    const items: CharacterItem[] = [];
    do {
      const next = await api.getCharacterItems(characterId, from, offset + items.length);
      items.push(...next.entries);
      if (!next.entries.length || offset + items.length >= next.total) break;
    } while (offset + items.length < upTo);
    setMoreLearned((was) => withGone(items, was, goneNow.current));
  };
  /** Takes an answer, and what was shown past its end again. */
  const after = (next: CharacterBook): void => {
    take(next);
    const had = moreLearned.length, start = next.learned.entries.length;
    if (had) fetchLearned(start, start + had).catch(() => couldNot('The rest couldn’t be loaded'));
  };
  const doing: Doing = {
    characterId, from, openedAt,
    change: (id, change) => api.correctCharacterItem(characterId, from, id, change).then(({ book: next }) => { after(next); return true; }, (error: unknown) => { couldNot('That couldn’t be saved', error); return false; }),
    forget: (id) => {
      markGone(id, true);
      back();
      api.forgetCharacterItem(characterId, from, id).then(({ book: next }) => {
        after(next);
        const timer = setTimeout(() => { timers.current.delete(timer); markGone(id, false); setMoreLearned((was) => was.filter((each) => each.id !== id)); load(); }, UNDO_MS);
        timers.current.add(timer);
      }, (error: unknown) => { markGone(id, false); couldNot('That couldn’t be forgotten', error); });
    },
  };
  const rename = (to: string): Promise<boolean> => api.renameCharacter(characterId, from, to).then(({ book: next }) => { take(next); return true; }, (error: unknown) => { couldNot('That couldn’t be saved', error); return false; });
  const undo = (id: string): void => {
    api.restoreCharacterItem(characterId, from, id).then(({ book: next }) => { markGone(id, false); after(next); }, () => couldNot('That couldn’t be put back'));
  };

  const learned = useMemo(() => {
    const ids = new Set(book?.learned.entries.map(({ id }) => id));
    return [...book?.learned.entries ?? [], ...moreLearned.filter(({ id }) => !ids.has(id))];
  }, [book, moreLearned]);
  const work = [...book?.experience.entries ?? [], ...extraWork], elsewhere = book?.experience.elsewhere;
  const held = learned.filter(({ id }) => !gone.has(id)).length;
  const journal = book?.journal ?? null, entries = journal?.entries ?? [], habits = journal?.habits ?? [];
  // The same as on their card (`cardTraits`).
  const traits = book && !habits.length ? traitsIn(book) : [];
  const reading = work.find((each) => workKey(each) === open);
  const trait = traits.find(({ id }) => id === open), item = learned.find(({ id }) => id === open), renaming = open === NAME,
    entry = entries.find(({ id }) => id === open), later = entries.flatMap((each) => each.after).find(({ id }) => id === open), habit = habits.find(({ id }) => id === open),
    over = entry ?? later ?? habit ?? trait ?? item ?? reading ?? (renaming || undefined);
  const example = trait?.example && entries.find(({ id }) => id === trait.example && !gone.has(id));
  // It may have been forgotten somewhere else meanwhile.
  useEffect(() => { if (open && book && !over) { trail.current = []; setOpen(null); } }, [open, book, over]);
  const here = work.find((each) => each.conversationId === session && each.current && (each.role === 'worker' || !each.messageId));
  /** What they learned from a piece of work, only where there is no doubt which it was. The same title can be of other work. */
  const taught = new Map<Experience, CharacterItem[]>();
  for (const lesson of learned) {
    const matches = lesson.home && lesson.on ? work.filter((each) => each.conversationId === lesson.on!.conversationId && each.title === lesson.on!.title) : [];
    if (matches.length === 1) taught.set(matches[0], [...taught.get(matches[0]) ?? [], lesson]);
  }
  const unread = { work: Math.max(0, (book?.experience.total ?? 0) - work.length), notes: Math.max(0, (book?.learned.total ?? 0) - held) };
  const onMoreWork = (): void => { api.getCharacterExperience(characterId, from, work.length).then(({ entries }) => setMoreWork((was) => [...was, ...entries]), () => couldNot('The rest couldn’t be loaded')); };
  const onMoreNotes = (): void => { fetchLearned(book!.learned.entries.filter(({ id }) => !gone.has(id)).length, held + 1).catch(() => couldNot('The rest couldn’t be loaded')); };
  /** Where the user is, to be brought back to from somebody else's. */
  const visit = onVisit && ((person: JournalPerson, entryId: string | null): void => onVisit(person, entryId, { name, open, trail: trail.current, top: page.current!.scrollTop, focus: `visit:${person.characterId}`, opener: openedFrom }));
  const link: LinkTo = ({ conversationId, at, className, children }) => <To {...{ conversationId, at, from, className }}>{children}</To>;
  const pageOf = ({ conversationId, messageId, title }: JournalWork): JSX.Element => {
    const words = title ?? 'Untitled session', theirs = work.find((each) => each.conversationId === conversationId && each.messageId === messageId), key = theirs && workKey(theirs);
    if (key) return <button type="button" className="journal-row" data-opens={key} onClick={() => show(key)}><span>{words}</span><ChevronRight size={17} aria-hidden /></button>;
    const inside = <><span>{words}</span><ChevronRight size={17} aria-hidden /></>;
    if (messageId) return <To conversationId={conversationId} at={{ messageId, seq: Number(messageId.slice(2)) }} from={from} className="journal-row">{inside}</To>;
    return conversationId === from ? <button type="button" className="journal-row" onClick={onOpenChat}>{inside}</button> : <Link className="journal-row" to={`/c/${encodeURIComponent(conversationId)}`}>{inside}</Link>;
  };
  const opening = entries.find(({ id }) => !gone.has(id)), others = entries.filter((each) => each !== opening);
  const forgottenEntry = (id: string): JSX.Element => <Gone key={id} inChat onUndo={() => undo(id)} />;
  const story = {
    opening: opening && <Opening key={opening.id} entry={opening} of={characterId} moon={moon} show={show} />,
    habits: habits.length > 0 && <Habits {...{ name, habits, show, gone }} forgotten={(id) => <Gone key={id} onUndo={() => undo(id)} />} />,
    earlier: others.length > 0 && (
      <section>
        <h3>{opening && others.some(({ at }) => at > opening.at) ? 'More' : 'Earlier'} with {first(name)}</h3>
        <ul>{others.map((each) => (gone.has(each.id) ? forgottenEntry(each.id) : <EntryRow key={each.id} entry={each} of={characterId} show={show} />))}</ul>
      </section>
    ),
    told: new Set(work.filter((each) => entries.some((one) => !gone.has(one.id) && one.work.conversationId === each.conversationId && one.work.messageId === each.messageId)).map(workKey)),
  };
  const opens = { show, gone, forgotten: ({ id, sources }: CharacterItem): JSX.Element => <Gone key={id} inChat={sources.length > 0} onUndo={() => undo(id)} /> };
  // A report they have gone on from since is the last, not how it stands.
  const status = here && progress && !(reported && here.result) && <div className="sheet-now">{!reported && <Lead>Now</Lead>}{progress}</div>;

  return (
    <PageMode.Provider value="light">
      <section ref={root} className="sheet" data-testid="character-sheet" data-moon={moon || undefined} data-back={(before && !over) || undefined} tabIndex={-1} role="dialog" aria-label={`About ${name}`}
        onKeyDown={(event) => { if (event.key !== 'Escape') return; event.stopPropagation(); if (open) back(); else if (before) before.go(); else onClose(); }}>
        <div className="sheet-bar" data-shown={!!over || !!before || past || undefined}>
          {over ? <button type="button" onClick={back}><ChevronLeft size={18} aria-hidden /><Face look={drawnAs(brief)} moon={moon} scale={1} /><b title={name}>{name}</b></button>
            : before ? <button type="button" onClick={before.go}><ChevronLeft size={18} aria-hidden /><b title={`Back to ${before.name}`}>Back to {before.name}</b></button>
            : past && <span aria-hidden><Face look={drawnAs(brief)} moon={moon} scale={1} /><b>{name}</b></span>}
          {(over || past) && <button type="button" className="sheet-chat" onClick={onOpenChat}><MessageSquareText size={16} aria-hidden />Chat</button>}
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Close" title="Close"><X size={18} /></button>
        </div>
        <div ref={page} className="sheet-page" onScroll={({ currentTarget }) => { setPast(currentTarget.scrollTop > HEADED); lookBelow(); }}>
          {over ? <>
            {entry ? <>
              <EntryPage {...{ entry, moon, show, link }} of={characterId} onVisit={visit} work={pageOf} notes={((kept) => kept.length > 0 && (
                <section><h3>{learnedBy(name, kept)}</h3><Findings {...opens} notes={kept} /></section>
              ))(learned.filter(({ id }) => entry.notes.includes(id)))} />
              <div className="sheet-does"><button type="button" className="sheet-forget" onClick={() => doing.forget(entry.id)}>Forget</button></div>
            </> : later ? <AfterPage after={later} {...{ moon, link }} of={characterId} onVisit={visit} work={pageOf} />
            : habit ? <HabitPage {...{ habit, link }} work={pageOf}>
              <div className="sheet-does"><button type="button" className="sheet-forget" onClick={() => doing.forget(habit.id)}>Forget</button></div>
            </HabitPage>
            : reading ? (
              <div className="journal-reader">
                <p>{reading === here ? NOW[reading.role] : begun(reading)}</p>
                <h2>{titleOf(reading)}</h2>
                {reading === here && status}
                {reading.result && <section><h3>{reading === here && progress && !reported ? 'Last report' : 'Report'}</h3><p>{reading.result.text}</p></section>}
                <div className="journal-links">
                  {reading.messageId ? <To conversationId={reading.conversationId} at={{ messageId: reading.messageId, seq: Number(reading.messageId.slice(2)) }} from={from}>{reading.role === 'worker' ? 'Original assignment' : 'Where it began'}</To>
                    : reading.conversationId === from ? <button type="button" onClick={onOpenChat}>Open chat</button> : <Link to={`/c/${encodeURIComponent(reading.conversationId)}`}>Open chat</Link>}
                  {reading.result && <To conversationId={reading.result.source.conversationId} at={reading.result.source} from={from}>Full report</To>}
                </div>
                {(taught.has(reading) || unread.notes > 0) && <section>
                  {taught.has(reading) && <><h3>{learnedBy(name, taught.get(reading)!)}</h3><Findings {...opens} notes={taught.get(reading)!} /></>}
                  {unread.notes > 0 && <button type="button" className="sheet-rest" onClick={onMoreNotes}>Look through {unread.notes} more {unread.notes === 1 ? 'note' : 'notes'}</button>}
                </section>}
              </div>
            ) : renaming ? <><h2 className="sheet-told">What to call them</h2><Correct text={name} label="Name" onSave={rename} onLeave={back} /></> : trait ? <>
              <h2 className="sheet-told sheet-trait"><TraitMark trait={trait.trait} />{TRAIT_WORDS[trait.trait]}</h2>
              <p className="trait-line">{TRAIT_LINES[trait.trait]}</p>
              {example && <Example entry={example} name={name} show={show} link={link} />}
              <details key={trait.id} className="trait-earned">
                <summary>How they earned this<ChevronDown size={16} aria-hidden /></summary>
                <p>{trait.because}</p>
                <Source sources={trait.sources} from={from} />
              </details>
              <div className="sheet-does"><button type="button" className="sheet-forget" onClick={() => doing.forget(trait.id)}>Forget trait</button></div>
            </> : <Learned key={item!.id} item={item!} doing={doing} name={name} session={session} onOpenChat={onOpenChat} />}
          </> : <>
            <header>
              <Portrait brief={brief} moon={moon} />
              <div>
                <h2>{name}</h2>
                <p>{book && <>First met {when(book.metAt)}{book.returned && day(book.metAt) !== 'today' && <><br />Last seen {when(book.returned.since)}</>}</>}</p>
                <button type="button" className="sheet-chat" onClick={onOpenChat}><MessageSquareText size={16} aria-hidden />Chat</button>
              </div>
            </header>
            {failed && !book && <p className="sheet-quiet">This couldn’t be opened. <button type="button" onClick={load}>Try again</button></p>}
            {book && <>
              {traits.length > 0 && <ul className="sheet-traits" aria-label="Seen in their recent work">
                {traits.map(({ id, trait: word }) => (gone.has(id) ? <Gone key={id} onUndo={() => undo(id)} />
                  : <li key={id}><button type="button" data-opens={id} onClick={() => show(id)}><TraitMark trait={word} />{TRAIT_WORDS[word]}{traits.length === 1 && <ChevronRight size={15} aria-hidden />}</button></li>))}
              </ul>}
              <Journal {...{ name, story, moon, work, here, status, learned, taught, unread, onMoreWork, onMoreNotes }} {...opens} />
              {elsewhere && <p className="sheet-quiet">Also worked in {elsewhere.projects === 1 ? 'another project' : `${elsewhere.projects} other projects`}</p>}
              {book.returned?.sameSession === false && <p className="sheet-quiet">{book.returned.withNothing ? 'New session. No earlier notes were sent to the agent.' : 'New session. Only saved notes carry over'}</p>}
              <button type="button" className="sheet-rest sheet-name" data-opens={NAME} onClick={() => show(NAME)}>Change name</button>
            </>}
          </>}
        </div>
        {/* The keyboard already goes through what is below, and scrolls to it. */}
        {more && <button type="button" className="sheet-more" tabIndex={-1} aria-hidden title="More below" onClick={() => page.current!.scrollBy({ top: page.current!.clientHeight * .75, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><ChevronDown size={18} strokeWidth={2.5} /></button>}
      </section>
    </PageMode.Provider>
  );
}
