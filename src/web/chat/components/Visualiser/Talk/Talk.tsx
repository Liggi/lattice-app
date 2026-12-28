import { type JSX, type RefObject, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, History, Maximize2, MessageSquareText, Minimize2, X } from 'lucide-react';
import { Face } from '../Character/Face';
import type { Talk as Doing } from '../Crew/actors';
import { HintsContext, OnLetterContext } from '../../StudyHint/hints';
import { PageMode } from '../../CodeHighlight/page-mode';
import { DecisionAskCard, useOpenAsk } from '../../Decision/DecisionAskCard';
import { attachmentMedia, isAttachmentBlock, MessageItem, UserMessageBody } from '../../MessageList/MessageItem';
import { ErrorBoundary } from '../../ErrorBoundary';
import { parseJson } from '@/utils/json';
import { wasJustSent } from '../../../utils/just-sent';
import { typedText } from '../../../utils/typed-text';
import { leaveTalk, leftAt, type LeftTalk } from '../../../navigation/visits';
import { type Line, textOf } from '../../../project/said';
import { markHeard, useHeard } from '../../../project/seen';
import type { Exchange } from './exchange';
import { CHOICES, type Phase, Post, LOW, MARGIN, OVER, roomFor, ROW, TIGHT, topOf, useAnchor, WIDE } from './Letter';
import { ReplyBar, type LetterReply } from './Reply';
import type { SendQuickReply } from './QuickReplies';
import './talk.css';

/** What the exchange has whoever it is with do in the picture. */
export interface Manner { talk?: Doing; unheard?: boolean; over?: boolean }
export interface Spot { left: number; top: number; height: number }

interface TalkProps {
  exchange: Exchange;
  conversationId: string;
  name: string;
  moon: boolean;
  still: boolean;
  ready: boolean;
  running: boolean;
  /** What it is really doing, in words, when that is known. */
  doing: string | null;
  /** Whether it is using anything to do that yet. */
  busy: boolean;
  /** Whoever it is with, in the picture, and whether they are on their way somewhere. */
  host: (Spot & { walking?: boolean }) | null;
  frame: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  /** For the scene to call when the room it has changes. */
  layWords: RefObject<(() => void) | null>;
  onManner: (manner: Manner) => void;
  onOpenChat: () => void;
  /** Who this is, and the way to all there is about them. Absent when the server knows nobody. */
  about?: { look: number; name: string; onOpen: () => void };
  /** Their sheet is over all of it. */
  covered: boolean;
}

/** Long enough at real work that a quick look at something on the way to an answer doesn't send them back to the table. */
const AT_WORK_MS = 4000;
const HEAR_MS = 1400;
/** About as long as saying the words, up to where they would be left staring at somebody who is still reading. */
const sayMs = (words: number): number => Math.min(6000, Math.max(1500, words * 260));
/** Drawing every line of a long conversation at once would hold up opening it. */
const PAGE = 24;
/** Every question there has been: one can still be open with others, and talk, after its card. */
const asksIn = (lines: readonly Line[]): string[] => lines.flatMap(({ ask }) => (ask ? [ask.id] : []));
const lastOf = (lines: readonly Line[], is: (line: Line) => boolean): string | null => [...lines].reverse().find(is)?.id ?? null;
const saidAt = ({ message }: Line): number => Date.parse(message.timestamp);
/** What they have said since `own`, a message of the user's, and since `heard`. */
const unheardIn = (lines: readonly Line[], heard: number, own: string | null): Line[] =>
  lines.slice(lines.findIndex(({ id }) => id === own) + 1).filter((line) => line.by === 'them' && saidAt(line) > heard);
/** Kept clear above a question. */
const HEAD = 10;
/** About two lines before a question. */
const SHORT = 90;
/** Of a message too long to show whole above its answer, its last few lines. */
const LEAD = 110;
/** The foot of the list, where words fade out while there are more below. */
const FADED = 24;
/** Something they said that is no longer than this stays by the reply box while its answer is read. */
const ASIDE = 90;
/** An answer this short is set larger, on a narrower letter. */
const BRIEF = 180;
/** The lines gone over again by the button for more. */
const OVERLAP = 61;
/** So little left under a page of a question that it goes on to the end. */
const LAST_BIT = 64;
/** Between something of the user's that was read and what still waits under it, as between two that wait. */
const BETWEEN = 6;
const tallOf = (it: Element | null | undefined): number => Math.ceil(it?.getBoundingClientRect().height ?? 0);
/** How far down the words something in them is. A picture and the paragraph beside it needn't share an offset parent. */
function topIn(node: HTMLElement, root: HTMLElement | null): number {
  let y = 0;
  for (let it: HTMLElement | null = node; it && it !== root; it = it.offsetParent as HTMLElement | null) y += it.offsetTop;
  return y;
}

const TWO_LINES = 48;

/** PhoneSwitcher holds the reply box over the keyboard with this while a reply is typed. */
const overKeyboard = (scene: HTMLElement | null): boolean => !!scene?.parentElement?.querySelector<HTMLElement>(':scope > .lattice-chat-footer')?.style.getPropertyValue('--switch-keyboard');

/** How far the choices are below the question pinned over them. */
const choicesFrom = (choices: HTMLElement, list: HTMLElement): number =>
  Math.floor(choices.getBoundingClientRect().top - list.getBoundingClientRect().top - (choices.closest('.ask')?.querySelector<HTMLElement>('.ask-head')?.offsetHeight ?? 0));

export function Talk({ exchange, conversationId, name, moon, still, ready, running, doing, busy, host: now, frame, scroller, layWords, onManner, onOpenChat, about, covered }: TalkProps): JSX.Element {
  const { lines, quiet, outgoing, refused, open, setOpen, at, newest, met, setMet } = exchange;
  const [act, setAct] = useState<Doing | undefined>();
  const [owed, setOwed] = useState<{ ms: number } | null>(null);
  const [start, setStart] = useState<string | null>(null);
  const heard = useHeard(conversationId);
  /** The one that is flying over to them. */
  const [post, setPost] = useState<string | null>(null);
  // Out of the picture for a moment, as while the conversation loads again, they are where they last were.
  const lastSeen = useRef(now);
  lastSeen.current = now ?? lastSeen.current;
  const host = lastSeen.current;

  /** One of the user's own that isn't known to have arrived in Lattice. */
  const going = outgoing.find(({ line }) => !line);
  /** It waits with those that haven't been read, from the moment it is sent. */
  const withGoing = useMemo((): Line[] => (going ? [...lines, { id: `going-${going.key}`, by: 'you', waits: { why: null }, message: { id: `going-${going.key}`, messageId: `going-${going.key}`, type: 'user', content: going.text, timestamp: new Date().toISOString() } }] : lines), [lines, going]);

  const timers = useRef<{ act?: ReturnType<typeof setTimeout>; hearsUntil: number }>({ hearsUntil: 0 });
  useEffect(() => () => clearTimeout(timers.current.act), []);
  /** They take in something of the user's. What was sent from here goes over to them as a letter. */
  const hear = (id: string): void => {
    clearTimeout(timers.current.act);
    timers.current.hearsUntil = Date.now() + HEAR_MS;
    const flies = open && !still && !document.hidden && outgoing.some(({ line }) => line === id);
    setPost(flies ? id : null);
    setAct(flies ? 'letter' : 'hear');
    timers.current.act = setTimeout(() => { setPost(null); setAct(undefined); }, HEAR_MS);
  };

  /** Every line there was last time, and how it stood. */
  const known = useRef<Map<string, { waits: boolean; words: number }> | null>(null);
  useEffect(() => {
    if (!ready) return;
    const before = known.current;
    const now = new Map(lines.map((line) => [line.id, { waits: line.waits !== undefined, words: line.by === 'them' ? textOf(line.message).split(/\s+/).length : 0 }]));
    known.current = now;
    if (!before) return;
    const first = lines.findIndex(({ id }) => before.has(id));
    let said = 0, own = -1, run = -2;
    lines.forEach((line, i) => {
      const old = before.get(line.id), it = now.get(line.id)!;
      // Several sent one after another are answered together.
      if (line.by === 'you' && !line.waits) {
        if (run !== i - 1) own = i;
        run = i;
      }
      // Anything before what was here already is an earlier page being loaded.
      if (i < first || (old && old.waits === it.waits && old.words === it.words)) return;
      if (line.by === 'them') {
        said += line.ask ? 12 : it.words - (old?.words ?? 0);
        if (own >= 0) setStart(lines[own].id);
      } else if (!line.waits) {
        if (!old || old.waits) setStart(line.id);
        if (open) setMet(true);
        hear(line.id);
      }
    });
    // Something said in the middle of other work isn't an answer to what they haven't read yet.
    if (open && said > 0 && !lines.some(({ waits }) => waits)) setMet(true);
    if (said > 0) setOwed((was) => ({ ms: Math.min(6000, (was?.ms ?? 0) + sayMs(said)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, ready]);

  // Real work, long enough to go back to the table for.
  const [atWork, setAtWork] = useState(false);
  useEffect(() => {
    if (!busy) { setAtWork(false); return; }
    const timer = setTimeout(() => setAtWork(true), AT_WORK_MS);
    return () => clearTimeout(timer);
  }, [busy]);
  // They come once they have read something of the user's or have something to say, and not for a message that is still waiting.
  useEffect(() => { if (atWork || !open) setMet(false); }, [atWork, open, setMet]);
  const over = open && met && !atWork;

  // Their words are there to read at once. The talking waits until they have stopped walking.
  const [settled, setSettled] = useState(true);
  useEffect(() => { setSettled(false); const timer = setTimeout(() => setSettled(true), still ? 0 : 1500); return () => clearTimeout(timer); }, [over, still]);
  const canSay = settled && !host?.walking;
  useEffect(() => {
    if (!owed || !canSay) return;
    const wait = setTimeout(() => {
      clearTimeout(timers.current.act);
      setPost(null);
      setAct('speak');
      setOwed(null);
      timers.current.act = setTimeout(() => setAct(undefined), owed.ms);
    }, Math.max(0, timers.current.hearsUntil - Date.now()));
    return () => clearTimeout(wait);
  }, [owed, canSay]);

  const asked = useOpenAsk(asksIn(lines)) !== null;
  const latest = lastOf(lines, ({ by, waits }) => by === 'you' && !waits);
  // One sent part-way through reading starts no new exchange: the words below it haven't been read yet.
  const continued = outgoing.find((sent) => sent.midLetter && sent.line === latest);
  const own = continued ? lastOf(lines, ({ by, waits, id }) => by === 'you' && !waits && !outgoing.some((sent) => sent.midLetter && sent.line === id)) : latest;
  const news = heard > 0 ? unheardIn(lines, heard, own) : [];
  const unheard = ready && !open && news.length > 0;
  /** What was new when it was opened from the balloon that says so. It stays marked until it is put away. Undefined while it is. */
  const [fresh, setFresh] = useState<Fresh | null | undefined>();
  if (open && ready && fresh === undefined) setFresh(news.length > 0 && !asked && !going && !at ? { line: news[0].id, several: news.length > 1 } : null);
  if (!open && fresh !== undefined) setFresh(undefined);

  /** Where the exchange before what was just sent starts, once the user has gone back to it. Undefined while it is put away. */
  const [back, setBack] = useState<string | null | undefined>();
  /** Where the exchange before `line` starts: what the user said that they last answered, or their answer where there is no such thing. */
  const before = (line: string | null): string | null => {
    const end = lines.findIndex(({ id }) => id === line), old = lines.slice(0, end < 0 ? undefined : end), said = lastOf(old, ({ by }) => by === 'them');
    return said && (lastOf(old.slice(0, old.findIndex(({ id }) => id === said)), ({ by }) => by === 'you') ?? said);
  };
  if (open && ready && back === undefined) {
    const left = at || going ? undefined : leftAt(conversationId).talk, place = (id: string | null | undefined): number => lines.findIndex((line) => line.id === id);
    setBack(left && left.newest === newest && place(left.line) >= 0 && place(left.line) < place(own) && lines.at(-1)?.by === 'you' ? before(own) : null);
  }
  if (!open && back !== undefined) setBack(undefined);
  // Sending anything but an answer to a sentence of theirs goes on from there.
  const lastSent = outgoing.at(-1), sentBefore = useRef(lastSent?.key);
  useLayoutEffect(() => {
    if (lastSent && lastSent.key !== sentBefore.current && !lastSent.midLetter) setBack((was) => (was ? null : was));
    sentBefore.current = lastSent?.key;
  }, [lastSent]);

  const manner = JSON.stringify({ talk: act, unheard: unheard || undefined, over: over || undefined } satisfies Manner);
  useLayoutEffect(() => onManner(parseJson(manner) as Manner), [manner, onManner]);

  // Opened by hand, it starts from the last thing the user said that was taken in.
  const wasOpen = useRef(open);
  /** What it was opened by sending. */
  const [opener, setOpener] = useState<number | undefined>();
  if (open && !wasOpen.current && going && opener === undefined) setOpener(going.key);
  if (!open && opener !== undefined) setOpener(undefined);
  useEffect(() => {
    if (open && !wasOpen.current) {
      if (!going) setStart(own);
      if (!going && (!running || asked)) setMet(true);
    }
    wasOpen.current = open;
  }, [open, going, own, running, asked, setMet]);

  const taken = lines.filter(({ waits }) => !waits).at(-1);
  // From what they have just read, before anything is said to it. With nothing to go by, as when it is still open after coming back from Chat, from the last thing of the user's that was taken in.
  const top = back && lines.some(({ id }) => id === back) ? back : continued ? own : taken?.by === 'you' ? taken.id : lines.some(({ id }) => id === start) ? start : own;
  const from = Math.max(0, lines.findIndex(({ id }) => id === top));
  const answered = lines.slice(from).some(({ by }) => by === 'them');
  const ended = ready && !running && !going && !quiet && taken?.by === 'you';
  const sent = outgoing.find(({ key }) => key === opener), unread = sent && (!sent.line || lines.some(({ id, waits }) => id === sent.line && waits));
  // Until what it was opened by is read, there is only that to show.
  const phase: Phase = unread && top !== back ? 'waiting' : answered ? 'voice' : 'sent';
  const shown = open && withGoing.length > 0 && host !== null;
  const box = useRef<HTMLDivElement>(null);
  return (
    <>
      {shown && (
        <Words
          key={conversationId}
          answers={exchange.reply}
          quickReply={ready && !asked && !going ? exchange.quickReply : undefined}
          own={own}
          // With nothing of the user's as far back as the page goes, both are null, and nobody has gone back.
          back={top !== null && top === back}
          onBack={before(latest) !== null ? () => setBack(before(latest)) : undefined}
          sentWhileReading={continued?.accepted ? continued.key : undefined}
          {...{ box, conversationId, lines: withGoing, from, phase, at: going ? 'start' : at ?? (fresh ? 'fresh' : 'end'), fresh: fresh ?? null, heard, newest, name, moon, still, host, frame, scroller, layWords, onOpenChat, about, covered }}
          status={going ? null : ended ? 'The turn ended without a reply' : running && (!answered || lines.at(-1)?.by === 'you') ? doing : null}
          onClose={() => setOpen(false)}
        />
      )}
      {shown && !still && post && <Post key={post} {...{ moon, host, frame, scroller }} />}
      {refused && <div role="alert" className="talk-refused">{refused}</div>}
    </>
  );
}

/** The first of the replies that were new, and whether there were more. */
interface Fresh { line: string; several: boolean }

interface WordsProps {
  answers?: LetterReply;
  /** Absent while there is nothing to answer that way. */
  quickReply?: SendQuickReply;
  /** The last of the user's own that what they say now comes after. */
  own: string | null;
  /** The user has gone back to what was said before their last message. */
  back: boolean;
  /** Goes there. Absent when nothing was. */
  onBack?: () => void;
  /** When a reply was sent part-way through reading. */
  sentWhileReading?: number;
  box: RefObject<HTMLDivElement | null>;
  conversationId: string;
  lines: Line[];
  from: number;
  phase: Phase;
  /** Where it opens: at the first new reply, or with none at the end of the last message, unless it was left part-way up. Or at the question, or at a message on its way. */
  at: 'end' | 'fresh' | 'question' | 'start';
  fresh: Fresh | null;
  /** The time of the newest reply they have read to its end. */
  heard: number;
  newest: number;
  name: string;
  moon: boolean;
  still: boolean;
  status: string | null;
  host: Spot;
  frame: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  layWords: RefObject<(() => void) | null>;
  onOpenChat: () => void;
  about?: { look: number; name: string; onOpen: () => void };
  covered: boolean;
  onClose: () => void;
}

/** Both sides of the exchange: what they say is a letter over their head, and what the user sends stands over the reply box. Opens on what is new, or the end of the last thing said, with the rest a scroll away. */
function Words({ answers, quickReply, own, back: wentBack, onBack, sentWhileReading, box, conversationId, lines, from, phase, at, fresh, heard, newest, name, moon, still, status, host, frame, scroller, layWords, onOpenChat, about, covered, onClose }: WordsProps): JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  /** Keeps what is quoted in sight. */
  const align = useRef<(() => void) | null>(null);
  const inside = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  /** The last thing said is still further down, by all but its first line. */
  const [ahead, setAhead] = useState(false);
  /** All that is left out of sight is the end of the question's card, which offers what the reply box does. */
  const [enough, setEnough] = useState(false);
  /** Their words go on above what is in sight. */
  const [past, setPast] = useState(false);
  /** There is a question to answer, and not all of it can be seen. */
  const [below, setBelow] = useState(false);
  /** It is above what is being read. */
  const [above, setAbove] = useState(false);
  /** The question written on the letter is in sight, and what the button under it leads to. */
  const [step, setStep] = useState<'choices' | 'more' | 'context' | null>(null);
  /** Where it was scrolled to when it was last put away, if nothing has happened since. */
  const [left] = useState(() => {
    const talk = at === 'end' || at === 'fresh' ? leftAt(conversationId).talk : undefined;
    return talk && talk.newest === newest && lines.some(({ id }) => id === talk.line) ? talk : null;
  });
  const [tall, setTall] = useState(left?.expanded === true);
  const tallNow = useRef(tall);
  tallNow.current = tall;
  const [earlier, setEarlier] = useState(() => (left ? Math.max(PAGE, Math.min(from, lines.length - 1) - lines.findIndex(({ id }) => id === left.line) + 1) : PAGE));
  const voice = phase === 'voice';
  // What was just sent stands by itself until there is an answer: with the rest over it, out of sight, it would scroll in a window as tall as one message.
  const first = Math.max(0, voice ? Math.min(from, lines.length - 1) - earlier + 1 : from);
  // What they haven't read yet stands under the rest, faded and in sight, so a reply that is coming in can be read from its start.
  const [shown, unread] = useMemo(() => [lines.slice(first).filter(({ waits }) => !waits), lines.filter(({ waits }) => waits)], [lines, first]);
  const openAsk = useOpenAsk(asksIn(lines)), asks = openAsk !== null, question = lines.find(({ ask }) => ask && ask.id === openAsk)?.id ?? null;
  const asking = lines.find(({ id }) => id === question)?.ask, paper = asking !== undefined && !asking.action && asking.options.length > 0;
  const top = lines[from]?.id;

  const long = tall || asks;
  // A short question stays by the reply box, where it was written, and the letter is only the answer.
  const mine = lines[from]?.by === 'you' ? lines[from].message : undefined, reply = lines[from + 1];
  const asked = voice && !wentBack && !asks && !fresh && unread.length === 0 && mine && reply?.by === 'them' && !mine.pastes?.length && !(Array.isArray(mine.content) && mine.content.some(isAttachmentBlock)) ? typedText(mine.content) : '';
  const aside = asked !== '' && asked.length <= ASIDE && !asked.includes('\n'), leading = aside ? reply.id : top;
  const answer = aside && !tall ? textOf(reply.message) : '', brief = answer !== '' && answer.length <= BRIEF && !/\n|!\[/.test(answer);

  const place = useAnchor({ host, frame, scroller, phase, paper, box, still });
  /** Where the list was put, until the user moves it. */
  const rests = useRef(true);
  /** Where that is: the question, the first new reply, the end of the last message, where it was left, the start of the exchange, or the last thing they said. */
  const to = useRef<'question' | 'fresh' | 'end' | 'left' | 'start' | 'before'>(at === 'question' && !asks ? 'end' : left ? 'left' : at === 'end' && paper && question === shown.at(-1)?.id ? 'question' : at);
  /** The last message as it was then. */
  const ending = useRef('');
  /** The most the list may take up, as it was last laid out. */
  const most = useRef(0);
  /** How tall the letter was with the quick replies closed, and where its foot stood in how much room when they opened. */
  const closed = useRef(0), stood = useRef<{ foot: number; room: number } | null>(null);
  /** Whether they opened in their row, once they are open. */
  const inRow = useRef<boolean | null>(null);
  /** Everything it was laid out for but where the speaker was. */
  const laidFor = useRef('');
  const putAt = useCallback((): number | null => {
    const it = list.current, first = it?.querySelector<HTMLElement>('[data-first]'), ask = it?.querySelector<HTMLElement>('[data-ask]');
    if (!it || !inside.current) return null;
    const end = inside.current.offsetHeight - most.current;
    // With as much of what came before as there is room for.
    if (to.current === 'fresh') return Math.max(0, Math.min(it.querySelector<HTMLElement>('.talk-fresh')?.offsetTop ?? end, end));
    if (to.current === 'end') return Math.max(0, end);
    if (to.current === 'before') {
      // Clear of the fade at the foot, with no edge of what the user said next.
      const next = [...it.querySelectorAll<HTMLElement>('[data-by=them]')].at(-1)?.nextElementSibling as HTMLElement | null | undefined;
      return Math.max(0, next ? Math.min(next.offsetTop + 20 - most.current, end) : end);
    }
    if (to.current === 'left' && left) return (it.querySelector<HTMLElement>(`[data-line="${CSS.escape(left.line)}"]`)?.offsetTop ?? end) + left.y;
    const at = (to.current === 'question' && ask) || first;
    if (!at) return null;
    // From the start of the exchange, or the last lines of what the user said when it is too long to leave room for the answer.
    if (at !== ask) {
      let last = at;
      while (last.dataset.by === 'you' && (last.nextElementSibling as HTMLElement | null)?.dataset.by === 'you') last = last.nextElementSibling as HTMLElement;
      return at.dataset.by === 'you' ? Math.max(at.offsetTop, Math.min(last.offsetTop + last.offsetHeight - LEAD, end)) : at.offsetTop;
    }
    if (paper) return at.offsetTop;
    // With what they said just before it, when there is the room.
    const before = at.previousElementSibling as HTMLElement | null;
    if (before?.dataset.by === 'them' && !before.hasAttribute('data-card') && inside.current.offsetHeight - before.offsetTop <= most.current) return before.offsetTop;
    return Math.max(0, at.offsetTop - HEAD);
  }, [left, paper]);
  /** Moved by hand, from where it was put. */
  const moved = useRef(false), wasPut = useRef(0);
  /** What is at the reading line, once the user has moved it. Pictures above it that come in late don't move it. */
  const reading = useRef<{ node: HTMLElement; y: number } | null>(null);
  /** How far down that is while it is a question, which gets shorter under what is being read, as when an answer is written on it. The browser moves the list up for that before it can be laid out again. */
  const onQuestion = useRef<number | null>(null);
  /** How long everything was when it was last laid out. */
  const laidLong = useRef(0);
  const keep = (): void => {
    const it = list.current, root = inside.current;
    if (!it || !root || rests.current || (onQuestion.current !== null && root.offsetHeight < laidLong.current)) return;
    const card = root.querySelector<HTMLElement>('[data-ask] .paper'), top = card ? topIn(card, root) : 0;
    onQuestion.current = card && top <= it.scrollTop + 20 && top + card.offsetHeight > it.scrollTop + 20 ? it.scrollTop : null;
    if (onQuestion.current !== null) { reading.current = null; return; }
    const inSight = [...root.querySelectorAll<HTMLElement>('.prose :is(p, h1, h2, h3, li, pre, table, figure, blockquote)')].filter((node) => {
      const y = topIn(node, root);
      return y + node.offsetHeight > it.scrollTop + 20 && y < it.scrollTop + it.clientHeight - 16;
    });
    const node = inSight.find((each) => !each.querySelector('picture[data-loading]')) ?? inSight[0];
    reading.current = node ? { node, y: topIn(node, root) } : null;
  };
  const theirs = (): void => { rests.current = false; moved.current = true; };
  /** The furthest back in the conversation that has been in sight. */
  const back = useRef<string | null>(null);
  const said = useRef({ lines, heard, own, covered });
  said.current = { lines, heard, own, covered };
  /** Counts as read, in order, each new reply whose end has been in sight. */
  const hear = useCallback(() => {
    const it = list.current;
    if (!it?.clientHeight || document.hidden || said.current.covered) return;
    const { lines, heard } = said.current, place = (id: string | null): number => lines.findIndex((line) => line.id === id);
    const drawn = [...it.querySelectorAll<HTMLElement>('[data-line]')], end = it.scrollTop + it.clientHeight;
    const upper = drawn.find((line) => line.offsetTop + line.offsetHeight > it.scrollTop)?.dataset.line ?? null;
    if (place(back.current) < 0 || place(upper) < place(back.current)) back.current = upper;
    const clear = end < it.scrollHeight - 10 ? end - FADED : Infinity;
    let read = 0;
    for (const line of unheardIn(lines, heard, said.current.own)) {
      // Until something has been read there is nothing for the rest to be new since.
      if (place(line.id) < place(back.current)) { if (heard) break; continue; }
      const box = drawn.find(({ dataset }) => dataset.line === line.id);
      if (!box || box.offsetTop + box.offsetHeight > clear) break;
      // A picture takes its real room only once it is in. One that was scrolled past may never load.
      if ([...box.querySelectorAll('img')].some((img) => !img.complete && topIn(img, inside.current) + img.offsetHeight >= it.scrollTop)) break;
      read = saidAt(line);
    }
    if (read) markHeard(conversationId, read);
  }, [conversationId]);
  const hearing = useRef(0);
  useEffect(() => {
    document.addEventListener('visibilitychange', hear);
    return () => { document.removeEventListener('visibilitychange', hear); cancelAnimationFrame(hearing.current); };
  }, [hear]);
  const look = useCallback(() => {
    const it = list.current;
    if (!it) return;
    // Being laid out can change its size again, so what is in sight is settled a frame later.
    cancelAnimationFrame(hearing.current);
    hearing.current = requestAnimationFrame(hear);
    setMore(it.scrollTop + it.clientHeight < it.scrollHeight - 10);
    const ask = it.querySelector<HTMLElement>('[data-ask]');
    setEnough(!paper && ask !== null && ask === [...it.querySelectorAll('.talk-line')].at(-1) && it.scrollTop + it.clientHeight > it.scrollHeight - 64);
    setAbove(ask !== null && ask.offsetTop + ask.offsetHeight < it.scrollTop + HEAD);
    setBelow(ask !== null && ask.offsetTop - HEAD > it.scrollTop + 4 && ask.offsetTop + ask.offsetHeight > it.scrollTop + it.clientHeight + 4);
    const choices = paper && ask ? ask.querySelector<HTMLElement>('.ask-options') : null, onIt = ask !== null && ask.offsetTop <= it.scrollTop + 4 && ask.offsetTop + ask.offsetHeight > it.scrollTop + HEAD;
    const away = choices ? choicesFrom(choices, it) : 0;
    setStep(!choices || !onIt ? null
      : away > 4 && choices.getBoundingClientRect().bottom > it.getBoundingClientRect().bottom ? 'choices'
      : it.scrollTop + it.clientHeight < it.scrollHeight - 10 ? 'more' : ask!.offsetTop < it.scrollTop - 4 ? 'context' : null);
    // Of the user's own, only when it is all there is.
    setPast([...it.querySelectorAll<HTMLElement>(voice ? '[data-by=them]' : '.talk-line')].some((line) => line.offsetTop < it.scrollTop && line.offsetTop + line.offsetHeight > it.scrollTop + 24));
    // Their question is in the letter itself once they have gone back to it.
    const start = it.querySelector<HTMLElement>('[data-first]');
    box.current?.toggleAttribute('data-back', !!start && it.scrollTop < start.offsetTop - 1);
    const last = [...it.querySelectorAll<HTMLElement>('.talk-line')].at(-1);
    setAhead(!!last && last.offsetTop + 36 > it.scrollTop + it.clientHeight);
  }, [hear, box, voice, paper]);
  /** The same for what waits, which is laid out from its foot. */
  const lookOver = useCallback(() => {
    const it = foot.current;
    it?.toggleAttribute('data-past', it.scrollHeight - it.clientHeight + it.scrollTop > 2);
    it?.toggleAttribute('data-more', it.scrollTop < -2);
  }, []);
  /** As tall as the exchange, up to the room there is. What came before it stays out of sight above. */
  const size = useCallback(() => {
    const it = list.current, room = frame.current?.clientHeight;
    if (!it || !room || !inside.current) return;
    const waiting = foot.current;
    // Before anything is measured: with less room there is less round the words.
    const clear = room - (voice && waiting ? waiting.offsetHeight + 12 : 0);
    // Also where opening the quick replies under the words would leave fewer than two lines of them, as with a draft on a small phone: they are in their row until they are closed.
    const over = !!answers?.over, opened = !!bar.current?.querySelector('[data-reply-choices]');
    if (!opened) inRow.current = null;
    else inRow.current ??= !!box.current && it.clientHeight + box.current.offsetTop - topOf(tall) - 6 - (over ? OVER : CHOICES) < TWO_LINES;
    box.current?.toggleAttribute('data-tight', clear < TIGHT || !!inRow.current);
    box.current?.toggleAttribute('data-in-row', clear >= TIGHT && !!inRow.current);
    box.current?.toggleAttribute('data-low', clear < LOW);
    const mark = it.querySelector<HTMLElement>('[data-first]')?.offsetTop ?? 0, card = it.querySelector<HTMLElement>('[data-ask]');
    const gap = !waiting || phase === 'waiting' ? 0 : voice ? 12 : BETWEEN;
    const own = phase === 'waiting' ? 0 : voice ? inside.current.offsetHeight - mark : tallOf(inside.current), sent = own + gap + tallOf(waiting?.firstElementChild);
    // While the quick replies are open, the end stays in sight if it was.
    // With less height than this they open in their own row, and take none.
    const choosing = clear >= TIGHT && opened && !inRow.current;
    // A message is being typed in the reply box over a phone's keyboard: what it answers has the room of whoever said it, and of the buttons, until the keyboard goes.
    const typing = voice && !asks && !waiting && !choosing && room < TIGHT && overKeyboard(frame.current);
    box.current?.toggleAttribute('data-typing', typing);
    box.current?.toggleAttribute('data-over', over);
    if (choosing && rests.current && it.clientHeight > 0 && it.scrollTop + it.clientHeight >= it.scrollHeight - 10) to.current = 'end';
    if (!choosing) stood.current = null;
    else if (box.current && !box.current.hasAttribute('data-quick')) stood.current = { foot: box.current.offsetTop + closed.current, room };
    box.current?.toggleAttribute('data-quick', choosing);
    const compact = choosing && room < 590;
    box.current?.toggleAttribute('data-quick-compact', compact);
    const beside = roomFor(room, host, phase, { long, tall, paper, choosing, aside: aside && !tall && !compact && room >= TIGHT, sent });
    // On a phone on its side their name and the buttons are beside the letter, and more than a line or two has the room of whoever said it there too.
    // Over a keyboard Rome keeps its own, with the words alone.
    // By the row alone, so that nothing opened in it moves the letter.
    const first = (typing && !over) || (voice && !asks && room < LOW && (frame.current?.clientWidth ?? 0) >= WIDE && (tall || own + ROW > beside));
    box.current?.toggleAttribute('data-words-first', first);
    // The words give the quick replies their room and the foot stays where it was, however long the message: moved, one that sends could be where they were opened.
    const fixed = choosing && box.current && stood.current?.room === room ? stood.current.foot - topOf(tall) - 6 - (box.current.offsetHeight - it.offsetHeight - (bar.current?.offsetHeight ?? 0)) : Infinity;
    const space = Math.min(fixed, first ? room - 3 * MARGIN : typing ? room - 2 * MARGIN : beside);
    // Under one that has been read, both are whole when there is the room, and otherwise the later one comes first.
    if (waiting) waiting.style.maxHeight = `${voice ? Math.min(space * 0.47, 180) : Math.max(space - own - gap, phase === 'waiting' ? space : space * 0.6)}px`;
    most.current = phase === 'waiting' ? 0 : Math.max(32, space - (bar.current?.offsetHeight ?? 0) - (waiting ? tallOf(waiting) + gap : 0));
    // Its width changes with the scale it is drawn at, as when a keyboard goes, and until it has they stand where they did in the other.
    const picture = scroller.current?.firstElementChild?.clientWidth;
    // Coming over, they leave the letter more room as they go. It takes only what there are more words below for: any more would push down what is being read.
    const now = `${lines.at(-1)?.id} ${lines.at(-1)?.message.timestamp}`, forThis = [room, tall, long, aside, phase, waiting?.offsetHeight, now, choosing, picture].join();
    if (!choosing && laidFor.current === forThis && (to.current === 'end' || !rests.current)) most.current = Math.min(most.current, Math.max(it.clientHeight, inside.current.offsetHeight - it.scrollTop));
    laidFor.current = forThis;
    // The question alone only when there isn't the room for what led up to it as well.
    // From the card, when it is what they came for and the talk about it is below.
    const start = to.current === 'question' && card && (paper || card.offsetTop < mark) ? Math.max(0, card.offsetTop - (paper ? 0 : HEAD)) : mark;
    const whole = to.current !== 'left' && inside.current.offsetHeight - start <= most.current;
    // What comes in goes below what is being read. When all of it was in sight, it goes on from the start.
    if (ending.current && ending.current !== now && rests.current && (to.current === 'fresh' || to.current === 'end' || to.current === 'left' || to.current === 'before')) {
      if (to.current !== 'left' && it.scrollTop <= start + 1) to.current = 'start';
      else rests.current = false;
    }
    ending.current = now;
    const put = whole ? start : putAt(), ended = (it.scrollTop > 0 || choosing) && it.scrollTop + it.clientHeight >= it.scrollHeight - 2;
    box.current?.style.setProperty('--waits', `${voice ? 0 : tallOf(waiting) + gap}px`);
    // Nothing scrolls, by so much as part of a pixel, when what was sent is all there.
    it.style.height = phase === 'sent' && own <= most.current ? '' : `${Math.ceil(Math.min(most.current, inside.current.offsetHeight - (put ?? 0)))}px`;
    // What comes and goes above or below it doesn't move what the list was put at.
    if (rests.current && put !== null) { it.scrollTop = put; wasPut.current = it.scrollTop; onQuestion.current = paper && to.current === 'question' ? it.scrollTop : null; }
    if (!rests.current && onQuestion.current !== null && it.scrollTop < onQuestion.current) it.scrollTop = onQuestion.current;
    laidLong.current = inside.current.offsetHeight;
    const kept = reading.current;
    if (!rests.current && kept?.node.isConnected) {
      const y = topIn(kept.node, inside.current);
      // Writing the current position back interrupts a smooth page-down.
      if (y !== kept.y) it.scrollTop += y - kept.y;
      kept.y = y;
    }
    // With less room than before, as when Reply comes in under the words, the end stays in sight for somebody who has read to it.
    // An answer being written to a question further up keeps itself in sight.
    if (!rests.current && ended && !it.querySelector('.paper textarea:focus')) it.scrollTop = it.scrollHeight;
    // For a question written on it. Watching its own size as well would have the two answer each other.
    it.dispatchEvent(new Event('laidout'));
    place();
    if (!choosing) closed.current = box.current?.offsetHeight ?? 0;
    align.current?.();
    look();
    lookOver();
  }, [asks, box, frame, scroller, tall, long, paper, aside, voice, phase, host, lines, place, look, lookOver, putAt, answers?.over]);
  // Nothing that came in under the sheet has been read until it is gone.
  useEffect(() => { if (!covered) look(); }, [covered, look]);
  const replies = voice && answers !== undefined;
  const hints = useContext(HintsContext), latest = shown.at(-1), atFoot = replies && latest?.by === 'them' ? latest.id : null;
  const quick = quickReply && !asks && !wentBack && latest?.by === 'them' && !latest.ask
    ? { message: latest.id, words: textOf(latest.message), free: !unread.length, seen: !ahead, read: !more && !unread.length, send: quickReply } : undefined;
  const onLetter = useMemo(() => (voice ? { moon, atFoot } : null), [voice, moon, atFoot]);
  /** With an answer, what was said before is over it again, and without one it isn't. A place in either is no place in the other. */
  const wasVoice = useRef(voice);
  useLayoutEffect(() => {
    if (voice !== wasVoice.current) {
      to.current = voice && wentBack ? 'before' : 'start';
      rests.current = true;
      moved.current = false;
      reading.current = null;
    }
    wasVoice.current = voice;
  }, [voice, wentBack]);
  useLayoutEffect(size);
  useLayoutEffect(() => {
    const again = (): void => size(), observer = new ResizeObserver(again);
    observer.observe(inside.current!);
    if (foot.current) observer.observe(foot.current);
    layWords.current = again;
    return () => { observer.disconnect(); layWords.current = null; };
  }, [size, layWords]);
  // The picture goes along as the letter gets taller or shorter.
  const resize = (): void => {
    if (!still) list.current?.setAttribute('data-grows', '');
    setTall(!tall);
  };
  useLayoutEffect(() => {
    const it = list.current;
    if (!it?.hasAttribute('data-grows')) return;
    let next = requestAnimationFrame(function step() { place(); next = requestAnimationFrame(step); });
    const stop = (): void => { cancelAnimationFrame(next); it.removeAttribute('data-grows'); };
    const timer = setTimeout(() => { stop(); layWords.current?.(); }, 320);
    return () => { clearTimeout(timer); stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tall]);
  useEffect(() => {
    const view = scroller.current;
    view?.addEventListener('scroll', place, { passive: true });
    return () => view?.removeEventListener('scroll', place);
  }, [scroller, place]);
  // Left part-way up by hand, it opens there again while nothing new has come. Otherwise it opens at what is new, or at the end.
  const newestNow = useRef(newest);
  newestNow.current = newest;
  useLayoutEffect(() => {
    const it = list.current!;
    return () => {
      const atEnd = it.scrollTop + it.clientHeight >= it.scrollHeight - 10;
      const theirPlace = !atEnd && (moved.current ? Math.abs(it.scrollTop - wasPut.current) > 2 : to.current === 'left');
      const line = theirPlace ? [...it.querySelectorAll<HTMLElement>('[data-line]')].find((each) => each.offsetTop + each.offsetHeight > it.scrollTop) : undefined;
      leaveTalk(conversationId, line && { line: line.dataset.line!, y: it.scrollTop - line.offsetTop, newest: newestNow.current, ...(tallNow.current && { expanded: true }) } satisfies LeftTalk | undefined);
    };
  }, [conversationId]);
  const opening = useRef(true);
  /** For telling a new exchange from finding out which one it opened on. */
  const ownBefore = useRef(own);
  // To the start of an exchange when there is a new one. Nothing else that comes in moves what is being read.
  useLayoutEffect(() => {
    if (!opening.current && ownBefore.current !== own) {
      to.current = 'start';
      rests.current = true;
      moved.current = false;
      reading.current = null;
    }
    opening.current = false;
    ownBefore.current = own;
    size();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top]);
  // A question comes into view with its choices when there is only a line or two before it. Anybody in the middle of more than that keeps their place, and the button below takes them to it.
  const askedBefore = useRef(question);
  useLayoutEffect(() => {
    if (askedBefore.current === question) return;
    askedBefore.current = question;
    const mark = list.current?.querySelector<HTMLElement>('[data-first]'), ask = list.current?.querySelector<HTMLElement>('[data-ask]');
    if (!question || !mark || !ask || !rests.current || ask.offsetTop < mark.offsetTop || ask.offsetTop - mark.offsetTop - mark.offsetHeight > SHORT) return;
    to.current = 'question';
    size();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);
  /** Pages are added above what is being read, which stays where it is. */
  const depth = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (depth.current !== null && list.current) list.current.scrollTop += list.current.scrollHeight - depth.current;
    depth.current = null;
  }, [first]);

  // One just sent is shown at its end while it waits, as it was in the reply box. It is laid out from its foot, where 0 is.
  const lastSent = unread.at(-1)?.id;
  useLayoutEffect(() => {
    if (!lastSent || !foot.current) return;
    foot.current.scrollTop = 0;
    // So is the one before it, over it.
    if (phase === 'sent') { rests.current = true; size(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSent]);

  /** Those that have waited here, which come up to full strength when they join the rest. */
  const waited = useRef(new Set<string>());
  useEffect(() => { for (const { id } of unread) waited.current.add(id); }, [unread]);

  /** To the last thing they said before it asked. */
  const earlierThan = (line: Line): (() => void) | undefined => {
    const before = shown.slice(0, shown.indexOf(line)).filter(({ by, ask }) => by === 'them' && !ask).at(-1);
    return before && (() => {
      theirs();
      const it = list.current!, node = it.querySelector<HTMLElement>(`[data-line="${CSS.escape(before.id)}"]`);
      if (node) it.scrollTop = node.offsetTop;
      keep();
    });
  };
  const draw = (line: Line): JSX.Element => (
    <div key={line.id} data-line={line.id} data-message-id={line.by === 'them' ? line.id : undefined} data-by={line.by} data-first={line.id === leading || undefined} data-ask={line.id === question || undefined} data-card={line.ask && (line.ask.action ? 'plugin' : 'paper')} data-waits={!!line.waits || undefined} data-joined={(!line.waits && waited.current.has(line.id)) || undefined} className="talk-line">
      <ErrorBoundary name="Talk">{line.by === 'you' ? <Yours line={line} /> : line.ask ? <DecisionAskCard decision={line.ask} paper={{ onEarlier: earlierThan(line) }} /> : <MessageItem message={line.message} />}</ErrorBoundary>
    </div>
  );
  const outbox = unread.length > 0 && <div ref={foot} onScroll={lookOver} className={voice ? 'talk-unread talk-outbox' : 'talk-unread'}><div>{unread.map(draw)}</div></div>;
  const toQuestion = below || above;
  /** To where what is being read starts: a line at a time would take many taps where only one or two show. At once, as leaving the end smoothly is taken for still being there. */
  const startOfIt = (): void => {
    const it = list.current!, line = [...it.querySelectorAll<HTMLElement>('[data-by=them]')].filter((each) => each.offsetTop < it.scrollTop).at(-1);
    if (line) it.scrollTop = line.offsetTop;
  };
  const stepOn = (): void => {
    theirs();
    const it = list.current!, card = it.querySelector<HTMLElement>('[data-ask]')!, behavior = still ? 'auto' : 'smooth';
    const left = it.scrollHeight - it.clientHeight - it.scrollTop;
    const page = Math.max(24, it.clientHeight - OVERLAP - (card.querySelector<HTMLElement>('.ask-head')?.offsetHeight ?? 0));
    // At once: leaving the end smoothly is taken for still being there.
    if (step === 'context') { it.scrollTop = card.offsetTop; keep(); }
    else it.scrollBy({ top: step === 'choices' ? choicesFrom(card.querySelector<HTMLElement>('.ask-options')!, it) : left - page < LAST_BIT ? left : page, behavior });
  };
  const onwards = phase !== 'waiting' && (step ? (
    <button type="button" className="talk-more" onClick={stepOn}>
      {step === 'choices' ? `${asking?.options.length} choices` : step === 'more' ? 'More' : 'Context'}{step === 'context' ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
    </button>
  ) : ((more && !enough) || above) && (
    <button type="button" className="talk-more" aria-label={toQuestion ? 'To the question' : 'Further down'} title={toQuestion ? 'To the question' : 'Further down'} onClick={() => {
      theirs();
      const it = list.current!, behavior = still ? 'auto' : 'smooth';
      if (!toQuestion) { it.scrollBy({ top: Math.max(24, it.clientHeight - OVERLAP), behavior }); return; }
      to.current = 'question';
      // The letter it is written on is as tall as it needs, however short the reply that was being read.
      if (paper) { rests.current = true; moved.current = false; reading.current = null; }
      size();
      if (paper) return;
      it.scrollTo({ top: putAt() ?? 0, behavior });
    }}>
      {toQuestion && 'Question'}{above ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
    </button>
  ));
  /** Under the letter, unless something else is there. */
  const under = voice && (!asks || paper) && !outbox;
  return (
    <PageMode.Provider value={voice ? 'light' : 'dark'}>
      <OnLetterContext.Provider value={onLetter}>
      <div ref={box} className="talk" data-testid="talk" data-phase={phase} data-expanded={(voice && long) || undefined} data-brief={brief || undefined} data-moon={moon || undefined} data-still={still || undefined} data-ahead={ahead || undefined} role="log" aria-label={`You and ${name}`}>
        {voice && <div className="talk-tail" />}
        <div className="talk-body">
          <div ref={list} className="talk-list" data-more={(more && (enough ? 'little' : true)) || undefined} data-past={past || undefined} onScroll={() => { keep(); look(); }} onLoadCapture={look} onWheel={theirs} onTouchMove={theirs} onPointerDown={theirs} onKeyDown={theirs} tabIndex={0}>
            <div ref={inside} className="talk-inside">
              {voice && first > 0 && <button type="button" className="talk-earlier" onClick={() => { depth.current = list.current!.scrollHeight; setEarlier((n) => n + PAGE); }}>Earlier messages</button>}
              {shown.map((line) => (line.id === fresh?.line ? [<div key="fresh" className="talk-fresh">{fresh.several ? 'New replies' : 'New reply'}</div>, draw(line)] : draw(line)))}
              {status && <div className="talk-status" data-testid="talk-status">{status}</div>}
            </div>
          </div>
          <div ref={bar}>{replies && <ReplyBar reply={answers} name={about?.name ?? name} list={list} quick={quick} layout={size} align={align} sent={sentWhileReading} hint={atFoot === null ? undefined : hints.get(atFoot)} />}</div>
          {!voice && outbox}
          {!under && onwards}
        </div>
        {under && onwards}
        {about && <button type="button" className="talk-who" onClick={about.onOpen} aria-label={`About ${about.name}`} title={`About ${about.name}`}><Face look={about.look} moon={moon} scale={1} />{about.name}<ChevronRight size={15} aria-hidden /></button>}
        {voice && past && !step && <button type="button" className="talk-more talk-back" onClick={() => { theirs(); startOfIt(); }}>More above<ChevronUp size={16} aria-hidden /></button>}
        <div className="talk-tools">
          <button type="button" onClick={onClose} aria-label="Put away" title="Put away"><X size={16} /></button>
          {voice && (!paper || more || past || tall) && <button type="button" onClick={resize} aria-label={tall ? 'Smaller' : 'Taller'} title={tall ? 'Smaller' : 'Taller'}>{tall ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>}
          {!voice && onBack && <button type="button" onClick={onBack} aria-label="Earlier messages" title="Earlier messages"><History size={16} /></button>}
          <button type="button" onClick={onOpenChat} aria-label="Open in Chat" title="Open in Chat"><MessageSquareText size={16} /></button>
        </div>
      </div>
      {/* It is read out from the conversation, where it is as well. */}
      {aside && !tall && <div className="talk-asked" aria-hidden>{asked}</div>}
      {voice && outbox}
      </OnLetterContext.Provider>
    </PageMode.Provider>
  );
}

/** How many lines of a long one show until it is opened, as in talk.css. */
const FOLD_LINES = 3;

function Yours({ line: { message, waits } }: { line: Line }): JSX.Element {
  const { content, pastes } = message;
  const media = typeof content === 'string' ? [] : content.filter(isAttachmentBlock);
  const words = typedText(content);
  const [whole, setWhole] = useState(() => wasJustSent(words));
  const [long, setLong] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const it = text.current;
    if (!it) return;
    const measure = (): void => setLong(whole ? it.offsetHeight > FOLD_LINES * parseFloat(getComputedStyle(it).lineHeight) + 2 : it.scrollHeight > it.clientHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(it);
    return () => observer.disconnect();
  }, [whole, words]);
  // Folding a long one takes its foot away from under the reader.
  const folded = useRef(false);
  useLayoutEffect(() => { if (folded.current && !whole) text.current?.scrollIntoView({ block: 'nearest' }); folded.current = whole; }, [whole]);
  return (
    <>
      <div className="talk-yours">
        <div ref={text} className={whole ? undefined : 'talk-clamp'}><UserMessageBody text={words} pastes={pastes} media={media.length ? attachmentMedia(media) : undefined} fold={false} /></div>
        {long && <button type="button" className="talk-whole" onClick={() => setWhole(!whole)}>{whole ? 'Show less' : 'Show all'}</button>}
      </div>
      {/* As in Chat, only one that could not be handed over says anything. */}
      {waits?.why && <div className="talk-undelivered" data-testid="talk-waits">{`Not delivered: ${waits.why.replace(/\.$/, '')}. It will be tried again at the next turn`}</div>}
    </>
  );
}
