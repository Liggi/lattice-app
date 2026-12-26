/**
 * Who somebody is: their name and face, what they are like to work with, what
 * they have worked on, and what they have learned. It is the same for whoever
 * leads a project, those who work for it and a solo session, from their first
 * day. One trait or one thing learned opens over it, with what the user can do
 * about it. The scene, the letter and the draft stay as they were.
 */
import { type JSX, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import { ChevronLeft, ChevronRight, MessageSquareText, X } from 'lucide-react';
import type { CharacterBook, CharacterItem, Experience, ItemMaterial, ItemScope, ItemSource, PersonBrief, Trait } from '@/types/character';
import { api, ApiRequestError } from '../../../services/api';
import { messageHref, type MessageTarget, useMessageJump } from '../../ConversationView/message-jump';
import { ViewableImage } from '../../MessageList/ImageViewer';
import { localImageUrl, markdownComponents } from '../../MessageList/MessageItem';
import { PageMode } from '../../CodeHighlight/page-mode';
import { useToast } from '../../Toast/Toast';
import { Face } from './Face';
import { TraitMark } from './TraitMark';
import './sheet.css';

const TRAIT_WORDS: Record<Trait, string> = {
  meticulous: 'Meticulous', observant: 'Observant', persistent: 'Persistent', resourceful: 'Resourceful',
  collaborative: 'Collaborative', inquisitive: 'Inquisitive', 'self-critical': 'Self-critical',
};
const SCOPE_WORDS: Record<ItemScope, string> = { project: 'This project', repo: 'This repository', anywhere: 'Every project' };
/** The server puts something back for two minutes after it was forgotten. The offer ends a little before, so that taking it up always works. */
const UNDO_MS = 110_000;
/** The history comes first, so only the start of what they have learned is under it until the rest is asked for. */
const FIRST_LEARNED = 3;
/** By here the name at the head of the sheet is under the bar. */
const HEADED = 56;

const day = (at: number): string => (new Date(at).toDateString() === new Date().toDateString() ? 'today' : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long', ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }));
const shortDay = (at: number): string => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });

/** How long they have been about, and whether this is the agent they knew or somebody familiar who wasn't there. */
function sinceWords({ returned, metAt }: CharacterBook): { met: string; last: string | null; anew: boolean } {
  return { met: day(metAt) === 'today' ? 'First day today' : `Here since ${day(metAt)}`, last: returned && day(metAt) !== 'today' ? `Last here ${day(returned.since)}` : null, anew: returned?.sameSession === false };
}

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
  return { ...next, traitDetails: withGone(next.traitDetails, before.traitDetails, gone), learned: { ...next.learned, entries: withGone(next.learned.entries, before.learned.entries, gone) } };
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

const Source = ({ sources: [source], from, said = false }: { sources: readonly ItemSource[]; from: string; said?: boolean }): JSX.Element | null =>
  (source ? <To conversationId={source.conversationId} at={source} from={from}>{said ? 'See where you said it' : 'See where this happened'}</To> : null);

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
  useEffect(() => { const it = box.current!; it.focus(); it.setSelectionRange(it.value.length, it.value.length); }, []);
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

/** One thing they have learned: how it came about, and what the user can do about it. */
function Learned({ item, doing, name }: { item: CharacterItem; doing: Doing; name: string }): JSX.Element {
  const [correcting, setCorrecting] = useState(false);
  const { id, kind, text, because, said, lasting, on, scope, reference, sources, corrected, home, othersSee } = item, there = home || othersSee === 'words';
  const scopes = (['project', 'repo', 'anywhere'] as const).filter((each) => each !== 'anywhere' || each === scope);
  return correcting ? <Correct text={text} onSave={(words) => doing.change(id, { text: words })} onLeave={() => setCorrecting(false)} /> : (
    <>
      <h2 className="sheet-told">{text}</h2>
      {kind === 'ruled-out' && <p>They ruled this out</p>}
      {because && because !== text && <p>{because}</p>}
      {said && said !== text && <blockquote>{said}<footer>You</footer></blockquote>}
      {/* From another project, no quotation means only that it wasn't shared. */}
      {home && kind === 'preference' && !said && !corrected && <p className="sheet-quiet">This is how {name} understood you, not your own words</p>}
      {reference && <Material item={item} doing={doing} />}
      <p className="sheet-from">{on ? <>From <Link to={`/c/${encodeURIComponent(on.conversationId)}`}>{on.title ?? 'an untitled session'}</Link>, {day(item.learnedAt)}</> : home ? `Learned ${day(item.learnedAt)}` : othersSee === 'said' ? 'Your own words, from work in another project' : 'From work in another project'}{corrected && '. You changed this'}</p>
      <div className="sheet-settings">
        {home && kind === 'preference' && <label>Applies to <select value={lasting ? 'on' : 'once'} onChange={(event) => void doing.change(id, { lasting: event.target.value === 'on' })}><option value="once">That piece of work</option><option value="on">Work from then on</option></select></label>}
        {home && <label>Can be read in <select value={scope} onChange={(event) => void doing.change(id, { scope: event.target.value as ItemScope })}>{scopes.map((each) => <option key={each} value={each}>{SCOPE_WORDS[each]}</option>)}</select></label>}
        {home && <small>{othersSee === 'name' ? 'Others read only the file’s name' : othersSee === 'said' ? 'Others read only your own words' : scope === 'project' ? 'Sharing it shows others the words at the top' : 'Others read the words at the top'}</small>}
      </div>
      {there ? <div className="sheet-does"><Source sources={sources} from={doing.from} said={!!said} /><button type="button" onClick={() => setCorrecting(true)}>Correct</button><button type="button" className="sheet-forget" onClick={() => doing.forget(id)}>Forget</button></div>
        : <p className="sheet-quiet">It can be changed or forgotten in the project it’s from</p>}
    </>
  );
}

/** Only what they kept is gone. An agent that reads the conversation again can still come across it there. */
const Gone = ({ onUndo, inChat }: { onUndo: () => void; inChat?: boolean }): JSX.Element => <li className="sheet-gone"><span>Forgotten{inChat && <small>The conversation it came from still has it</small>}</span><button type="button" onClick={onUndo}>Undo</button></li>;

/** Something that opens over the sheet. */
const Row = ({ id, children, onOpen }: { id: string; children: ReactNode; onOpen: (id: string) => void }): JSX.Element =>
  <li><button type="button" className="sheet-row" data-opens={id} onClick={() => onOpen(id)}><span>{children}</span><ChevronRight size={17} aria-hidden /></button></li>;

/** One piece of work, linked to where it began, and what came of it to where they said so. */
function Work({ work: { conversationId, messageId, title, from, current, result }, here, onOpenChat }: { work: Experience; here: string; onOpenChat: () => void }): JSX.Element {
  const words = title ?? 'Untitled session';
  return (
    <li className="sheet-work">
      {messageId ? <To conversationId={conversationId} at={{ messageId, seq: Number(messageId.slice(2)) }} from={here}>{words}</To>
        : conversationId === here ? <button type="button" onClick={onOpenChat}>{words}</button> : <Link to={`/c/${encodeURIComponent(conversationId)}`}>{words}</Link>}
      <time>{current ? 'Now' : shortDay(from)}</time>
      {result && <To className="sheet-result" conversationId={result.source.conversationId} at={result.source} from={here}>{result.text}</To>}
    </li>
  );
}

export interface SheetProps {
  brief: PersonBrief;
  /** The conversation it is read from. */
  from: string;
  moon: boolean;
  onOpenChat: () => void;
  onClose: () => void;
}

export function Sheet({ brief, from, moon, onOpenChat, onClose }: SheetProps): JSX.Element {
  const { characterId } = brief;
  const [book, setBook] = useState<CharacterBook | null>(null), name = book?.name ?? brief.name;
  const [failed, setFailed] = useState(false);
  /** What has been asked for past the first of each list. */
  const [moreLearned, setMoreLearned] = useState<CharacterItem[]>([]), [moreWork, setMoreWork] = useState<Experience[]>([]);
  const [all, setAll] = useState(false);
  /** The trait or the thing learned that is open over it. */
  const [open, setOpen] = useState<string | null>(null);
  const [gone, setGone] = useState<Ids>(new Set());
  /** Their name has gone by, and is in the bar instead. */
  const [past, setPast] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const goneNow = useRef(gone), root = useRef<HTMLElement>(null), page = useRef<HTMLDivElement>(null), timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const { showToast } = useToast();
  useEffect(() => { const it = root.current, before = document.activeElement, running = timers.current; it?.focus({ preventScroll: true }); return () => { running.forEach(clearTimeout); if (before instanceof HTMLElement && before.isConnected && (document.activeElement === document.body || it?.contains(document.activeElement))) before.focus({ preventScroll: true }); }; }, []);

  const take = useCallback((next: CharacterBook) => { setFailed(false); setBook((was) => merge(next, was, goneNow.current)); }, []);
  const markGone = (id: string, is: boolean): void => {
    const next = new Set(goneNow.current);
    if (is) next.add(id); else next.delete(id);
    goneNow.current = next;
    setGone(next);
  };
  const load = useCallback(() => { api.getCharacterBook(characterId, from).then(({ book: next }) => take(next), () => setFailed(true)); }, [characterId, from, take]);
  // Asked for again when something about them has changed while it is open.
  const version = JSON.stringify(brief);
  useEffect(load, [load, version]);

  // The sheet is where it was left when what was open over it is closed.
  const left = useRef<{ top: number; id: string } | null>(null);
  const show = (id: string): void => { left.current = { top: page.current!.scrollTop, id }; setOpen(id); };
  const back = (): void => setOpen(null);
  useLayoutEffect(() => {
    const it = page.current!, was = left.current;
    if (open) { it.scrollTop = 0; root.current!.focus({ preventScroll: true }); return; }
    if (!was) return;
    left.current = null;
    it.scrollTop = was.top;
    (it.querySelector<HTMLElement>(`[data-opens="${CSS.escape(was.id)}"]`) ?? root.current!).focus({ preventScroll: true });
  }, [open]);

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
  const work = [...book?.experience.entries ?? [], ...moreWork], elsewhere = book?.experience.elsewhere;
  const held = learned.filter(({ id }) => !gone.has(id)).length, rest = (book?.learned.total ?? 0) - (all ? held : Math.min(held, FIRST_LEARNED));
  const trait = book?.traitDetails.find(({ id }) => id === open), item = learned.find(({ id }) => id === open), renaming = open === NAME, over = trait ?? item ?? (renaming || undefined);
  // It may have been forgotten somewhere else meanwhile.
  useEffect(() => { if (open && book && !over) setOpen(null); }, [open, book, over]);
  const since = book && sinceWords(book);

  return (
    <PageMode.Provider value="light">
      <section ref={root} className="sheet" data-testid="character-sheet" data-moon={moon || undefined} tabIndex={-1} role="dialog" aria-label={`About ${name}`}
        onKeyDown={(event) => { if (event.key !== 'Escape') return; event.stopPropagation(); if (open) back(); else onClose(); }}>
        <div className="sheet-bar" data-shown={!!over || past || undefined}>
          {over ? <button type="button" onClick={back}><ChevronLeft size={18} aria-hidden /><Face look={brief.look} moon={moon} scale={1} />{name}</button>
            : past && <span aria-hidden><Face look={brief.look} moon={moon} scale={1} />{name}</span>}
          {(over || past) && <button type="button" className="sheet-chat" onClick={onOpenChat}><MessageSquareText size={16} aria-hidden />Chat</button>}
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Close" title="Close"><X size={18} /></button>
        </div>
        <div ref={page} className="sheet-page" onScroll={({ currentTarget }) => setPast(currentTarget.scrollTop > HEADED)}>
          {over ? <>
            {renaming ? <><h2 className="sheet-told">What to call them</h2><Correct text={name} label="Name" onSave={rename} onLeave={back} /></> : trait ? <>
              <h2 className="sheet-told sheet-trait"><TraitMark trait={trait.trait} />{TRAIT_WORDS[trait.trait]}</h2>
              <p>{trait.because}</p>
              <div className="sheet-does"><Source sources={trait.sources} from={from} /><button type="button" className="sheet-forget" onClick={() => doing.forget(trait.id)}>Forget</button></div>
            </> : <Learned key={item!.id} item={item!} doing={doing} name={name} />}
          </> : <>
            <header>
              <Face look={brief.look} moon={moon} scale={4} />
              <div>
                <h2>{name}</h2>
                <p>{since?.met ?? ' '}{since?.last && <><br />{since.last}</>}</p>
                <button type="button" className="sheet-chat" onClick={onOpenChat}><MessageSquareText size={16} aria-hidden />Chat</button>
              </div>
            </header>
            {failed && !book && <p className="sheet-quiet">This couldn’t be opened. <button type="button" onClick={load}>Try again</button></p>}
            {book && <>
              {since?.anew && <p className="sheet-session">Back in a new session, with what they learned but not the earlier conversations</p>}
              {book.traitDetails.length > 0 && <ul className="sheet-traits" aria-label="What they are like">
                {book.traitDetails.map(({ id, trait: word }) => (gone.has(id) ? <Gone key={id} onUndo={() => undo(id)} />
                  : <li key={id}><button type="button" data-opens={id} onClick={() => show(id)}><TraitMark trait={word} />{TRAIT_WORDS[word]}</button></li>))}
              </ul>}
              <section>
                <h3>Experience</h3>
                <ul>{work.map((each) => <Work key={`${each.conversationId} ${each.messageId ?? ''}`} work={each} here={from} onOpenChat={onOpenChat} />)}</ul>
                {work.length < book.experience.total && <button type="button" className="sheet-rest" onClick={() => { api.getCharacterExperience(characterId, from, work.length).then(({ entries }) => setMoreWork((was) => [...was, ...entries]), () => couldNot('The rest couldn’t be loaded')); }}>Show {book.experience.total - work.length} more</button>}
                {elsewhere && <p className="sheet-quiet">Also worked in {elsewhere.projects === 1 ? 'another project' : `${elsewhere.projects} other projects`}</p>}
              </section>
              {learned.length > 0 && <section>
                <h3>Learned along the way</h3>
                <ul>
                  {(all ? learned : learned.slice(0, FIRST_LEARNED)).map(({ id, text, on, state, sources }) => (gone.has(id) ? <Gone key={id} inChat={sources.length > 0} onUndo={() => undo(id)} />
                    : <Row key={id} id={id} onOpen={show}>{text}{state === 'missing' ? <small className="sheet-missing">The file is gone</small> : state === 'changed' ? <small className="sheet-missing">The file has changed since</small> : on?.title && <small>{on.title}</small>}</Row>))}
                </ul>
                {rest > 0 && <button type="button" className="sheet-rest" onClick={() => { if (!all) { setAll(true); return; } const had = book.learned.entries.filter(({ id }) => !gone.has(id)).length; fetchLearned(had, held + 1).catch(() => couldNot('The rest couldn’t be loaded')); }}>Show {rest} more</button>}
              </section>}
              {!book.traitDetails.length && !learned.length && <p className="sheet-quiet sheet-start">What {name} is like to work with, and what they learn from you, will show here as you work together</p>}
              <button type="button" className="sheet-rest sheet-name" data-opens={NAME} onClick={() => show(NAME)}>Change name</button>
            </>}
          </>}
        </div>
      </section>
    </PageMode.Provider>
  );
}
