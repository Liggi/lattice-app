/**
 * What somebody has learned, put to use: in front of them when it bears on the
 * work, opened as it is now, and added to as they go (types/character.ts).
 *
 * A session is given what bears on what it was asked, not everything they
 * know. Before each later message the server compares what it has been shown
 * with what is true now. So a correction or something forgotten reaches a
 * session that is already running, and a solo session that turns to design
 * finds the sketchbook then. When nothing moved, nothing is added.
 */
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { getHarnessSessionManager } from '../../harness/setup.js';
import { appendCustomHarnessEvent } from '../../harness/harness-custom-events.js';
import { getEvents, iterateEventsNewestFirst } from '../../session-history/repository.js';
import type { CharacterItem, ItemKind, ItemMaterial, ItemScope, Learned } from '../../types/character.js';
import { DECISION_ANSWERED_EVENT } from '../../types/decisions.js';
import { INPUT_DELIVERED_EVENT } from '../../types/immediate-delivery.js';
import { INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INBOX_WITHDRAWN_EVENT } from '../../types/inbox.js';
import {
  CHARACTER_CONSULTED_EVENT, CHARACTER_LEARNED_EVENT, CHARACTER_OFFERED_EVENT,
  type CharacterConsultedData, type CharacterLearnedData, type CharacterOfferedData,
} from '../../types/practice.js';
import { CONTEXT_RESTORE_END, isWorkerInput, SERVER_NOTE_END, SERVER_NOTE_PREFIX, stripContextRestore } from '../../types/worker-events.js';
import { bearingOn, workOf, type Work } from '../../utils/familiar-fit.js';
import { createLogger } from '../infrastructure/logger.js';
import { ConversationService } from './conversation-service.js';
import { keptHere, weighed, weighByRecentWork } from './familiar-faces.js';
import { itemsFor, learn, material, quotes, recordUse, reinforce, retire } from './knowledge.js';
import { writeGists } from './note-gists.js';
import { usersMessages } from './message-reactions.js';
import { cameWithNothing, personOf } from './people.js';
import { latticeCli } from './pickup-prompts.js';
import { UserName, userName } from '../user-profile.js';

const logger = createLogger('Practice');

/**
 * As many as somebody arrives with, and as many as a later message adds. The
 * fit counts a person's best three (COUNTED in familiar-fit.ts), and more than
 * brought them back is what the user was worried about: memories piling up
 * until they decide the work (2026-12-26). `recall` lists the rest.
 */
const BROUGHT = 3;
/** How far back the user's words are looked for. Every message of a long project's would hold up the turn. */
const SAID_WITHIN = 400;
/** Read to find what bears on the work. The newest: a person's shelves have no limit. */
const LOOKED_THROUGH = 200;

const write = (conversationId: string, type: string, data: unknown): number | null => {
  const manager = getHarnessSessionManager();
  return manager ? appendCustomHarnessEvent(manager, conversationId, type, data)?.seq ?? null : null;
};

/** What they go by in this conversation, and all of theirs that it is ever given. */
const goesBy = (characterId: string, conversationId: string, which: Parameters<typeof itemsFor>[2]): CharacterItem[] =>
  itemsFor(characterId, conversationId, cameWithNothing(conversationId) ? { ...which, learnedIn: conversationId } : which);

// ---------------------------------------------------------------------------
// In front of them

const KINDS: Record<Exclude<ItemKind, 'preference'>, string> = {
  reference: 'You worked from', 'ruled-out': 'You ruled out', finding: 'You found', memory: 'You remember',
};

/** Whose it is, and whether it was about one thing or meant to last. An account without the user's words is only what somebody made of them. */
function told({ kind, lasting, corrected, said, home }: CharacterItem): string {
  if (kind !== 'preference') return KINDS[kind];
  // From another project without a quotation, it is here because the user shared it.
  const who = said !== null || corrected ? `${UserName()} said` : home ? `As you understood it, ${userName()} wanted` : `${UserName()} shared this from other work`;
  return lasting ? `${who}, to hold from then on` : `${who}, of that one piece of work`;
}

/** On one line, and with nothing in it that would end the block it goes in. */
const plain = (text: string): string =>
  text.replaceAll(SERVER_NOTE_END, '').replaceAll(CONTEXT_RESTORE_END, '').replace(/\s+/g, ' ').trim();

function itemLine(item: CharacterItem): string {
  const { id, kind, text, because, said, on, learnedAt, reference, state } = item;
  const when = `${on?.title ? `on “${plain(on.title)}”, ` : ''}${new Date(learnedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const words = said && plain(said) !== plain(text) ? ` Their words: “${plain(said)}”` : '';
  const where = reference ? ` → ${plain(reference.path ?? reference.url ?? reference.title)}` : '';
  const now = state === 'missing' ? ' [the file is gone; go by the words only]'
    : state !== 'changed' ? ''
    : kind === 'reference' ? ' [changed since you last opened it]'
    : ' [its file has changed since, so check that it still holds]';
  return `- [${id}] ${told(item)} (${when}): ${plain(text)}${words}${because ? ` (${plain(because)})` : ''}${where}${now}`;
}

const howToUse = (cli: string, conversationId: string): string =>
  `These are things that happened, for you to weigh with what the repository, its guides and the shared notes say. What ${userName()} and the brief ask for now comes first, and this work may call for something else. \`${cli} session recall ${conversationId} <id>\` opens one, and without an id lists the rest. If one changed what you did, note it with \`${cli} session learn ${conversationId} --used <id>\`; if one turned out wrong, use \`--retire\`.`;

const offered = (characterId: string, items: readonly CharacterItem[], withdrawn: string[] = []): CharacterOfferedData =>
  ({ characterId, items: items.map(({ id, updatedAt, state }) => ({ id, updatedAt, state })), ...(withdrawn.length ? { withdrawn } : {}) });

const bearOn = (items: readonly CharacterItem[], work: Work, most: number): CharacterItem[] =>
  bearingOn(items.map(weighed), work, weighByRecentWork()).slice(0, most).map(({ item: { item } }) => item);

/**
 * What a familiar person starts a new session with, and the receipt to write
 * once the session has a log. `because` is what made them suit it.
 */
export function arrivesWith(conversationId: string, characterId: string, because: readonly CharacterItem[], work: { task?: string | null; brief: string }): { text: string; shown: CharacterOfferedData } | null {
  try {
    const others = goesBy(characterId, conversationId, { limit: LOOKED_THROUGH }).filter(({ id }) => !because.some((item) => item.id === id));
    const items = [...because, ...bearOn(others, workOf(work.task, work.brief), BROUGHT)].slice(0, BROUGHT);
    if (!items.length) return null;
    const cli = latticeCli();
    return {
      text: [
        'You have done work like this before. This is a new session, so you do not have those conversations, only some of what you kept from them. This may bear on it:',
        ...items.map(itemLine),
        howToUse(cli, conversationId),
      ].join('\n'),
      shown: offered(characterId, items),
    };
  } catch (err) {
    logger.warn('Could not say what they arrive with', { conversationId, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

export function noteOffered(conversationId: string, shown: CharacterOfferedData): void {
  write(conversationId, CHARACTER_OFFERED_EVENT, shown);
}

/** What this session has been shown, as it was then, and which of it went with a compaction. */
function shownIn(conversationId: string): { shown: Map<string, { updatedAt: number; state: string }>; lost: Set<string> } {
  const shown = new Map<string, { updatedAt: number; state: string }>(), lost = new Set<string>();
  const offers = getEvents(conversationId, { types: [CHARACTER_OFFERED_EVENT] });
  if (!offers.length) return { shown, lost };
  let compactedAt = 0;
  for (const { seq, data } of iterateEventsNewestFirst(conversationId, ['turn:end'])) {
    if (seq < offers[0].seq) break;
    if ((data as { compact?: boolean } | null)?.compact) { compactedAt = seq; break; }
  }
  for (const { seq, data } of offers) {
    const { items, withdrawn = [] } = data as CharacterOfferedData;
    for (const { id, updatedAt, state } of items) {
      shown.set(id, { updatedAt, state });
      if (seq < compactedAt) lost.add(id); else lost.delete(id);
    }
    for (const id of withdrawn) shown.delete(id);
  }
  return { shown, lost };
}

/**
 * The block to put in front of a session's next input: what was taken back or
 * put right since it was shown, and what bears on this message and wasn't.
 * Empty when neither, which is nearly always. Records what it shows.
 */
export function buildPracticeNote(conversationId: string, input: string): string {
  const { shown, lost } = shownIn(conversationId);
  const characterId = personOf(conversationId);
  if (!characterId) return '';
  const still = shown.size ? goesBy(characterId, conversationId, { ids: [...shown.keys()], limit: shown.size }) : [];
  const withdrawn = [...shown.keys()].filter((id) => !still.some((item) => item.id === id));
  const moved = still.filter((item) => {
    const was = shown.get(item.id)!;
    return lost.has(item.id) || was.updatedAt !== item.updatedAt || (was.state !== item.state && item.state !== 'current');
  });
  // A report from a worker is about their work, not a new piece of this one's.
  const message = stripContextRestore(input);
  const fresh = isWorkerInput(message) ? []
    : bearOn(goesBy(characterId, conversationId, { limit: LOOKED_THROUGH }).filter(({ id }) => !shown.has(id)), workOf(null, message), BROUGHT);
  if (!withdrawn.length && !moved.length && !fresh.length) return '';
  const cli = latticeCli();
  const text = [
    `${SERVER_NOTE_PREFIX} this is from what you kept from earlier work, not from the message.]`,
    ...(fresh.length ? ['This may bear on the message below:', ...fresh.map(itemLine)] : []),
    ...(moved.length ? ['You were shown this earlier. It now reads:', ...moved.map(itemLine)] : []),
    ...(withdrawn.length ? [`Taken back, so leave it out of your work from here on: ${withdrawn.map((id) => `[${id}]`).join(', ')}.`] : []),
    ...(fresh.length || moved.length ? [howToUse(cli, conversationId)] : []),
    SERVER_NOTE_END,
    '',
  ].join('\n');
  noteOffered(conversationId, offered(characterId, [...fresh, ...moved], withdrawn));
  return text;
}

// ---------------------------------------------------------------------------
// Going to it

export type Recalled =
  | { items: CharacterItem[] }
  | { item: CharacterItem; material: ItemMaterial | null };

function consulted(conversationId: string, item: CharacterItem, use: CharacterConsultedData['use']): void {
  const seq = write(conversationId, CHARACTER_CONSULTED_EVENT, { characterId: item.characterId, itemId: item.id, kind: item.kind, use, outcome: item.state } satisfies CharacterConsultedData);
  if (seq !== null) recordUse(item.id, conversationId, seq, use);
}

/** What everybody has kept that this conversation may read, for a coordinator to see who has met this before. */
export const everyonesHere = (conversationId: string): CharacterItem[] => keptHere(conversationId, { limit: LOOKED_THROUGH });

/** One of the things they can go by from here, or null when there is no such thing. */
function theirs(conversationId: string, itemId: string): CharacterItem | null {
  const characterId = personOf(conversationId);
  return (characterId && goesBy(characterId, conversationId, { ids: [itemId], limit: 1 })[0]) || null;
}

/** Everything they have here, or one thing as it is now. Only opening one is a use of it. */
export function recall(conversationId: string, itemId?: string): Recalled | null {
  if (!itemId) {
    const characterId = personOf(conversationId);
    return characterId ? { items: goesBy(characterId, conversationId, { limit: LOOKED_THROUGH }) } : null;
  }
  const item = theirs(conversationId, itemId);
  if (!item) return null;
  const now = item.reference ? material(itemId, conversationId) : null;
  consulted(conversationId, item, 'opened');
  return { item, material: now };
}

type Block = { type: string; name?: string; input?: unknown };
/** Files each session was offered, so that reading one straight from its path counts as opening it. */
const offeredFiles = new Map<string, { upTo: number; files: Map<string, string> }>();

/**
 * Called for each event. An agent that is given a path will often just read
 * it, which is as real a use as `recall`.
 */
export function noteOpened({ type, sessionId, seq, data }: SessionEvent): void {
  if ((type as string) === CHARACTER_OFFERED_EVENT) { offeredFiles.delete(sessionId); return; }
  if (type !== 'content') return;
  const { blocks } = data as { blocks?: Block[] };
  const paths = (blocks ?? []).flatMap(({ type: kind, name, input }) => {
    if (kind !== 'tool_use' || (name !== 'Read' && name !== 'view_image')) return [];
    const { file_path, path } = (input ?? {}) as { file_path?: unknown; path?: unknown };
    return [file_path ?? path].filter((value): value is string => typeof value === 'string');
  });
  if (!paths.length) return;
  try {
    let known = offeredFiles.get(sessionId);
    if (!known) {
      const ids = [...shownIn(sessionId).shown.keys()], characterId = ids.length ? personOf(sessionId) : null;
      const items = characterId ? goesBy(characterId, sessionId, { ids, limit: ids.length }) : [];
      known = { upTo: seq, files: new Map(items.flatMap(({ id, reference }) => (reference?.path ? [[reference.path, id] as const] : []))) };
      offeredFiles.set(sessionId, known);
    }
    for (const path of paths) {
      const id = known.files.get(path), item = id ? theirs(sessionId, id) : null;
      // Not from inside the callback that is still handing this event round.
      if (item) setImmediate(() => { consulted(sessionId, item, 'opened'); });
    }
  } catch (err) {
    logger.warn('Could not note what was opened', { sessionId, error: err instanceof Error ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------------
// Learning

const TALK = ['input:sent', 'input:resent', INBOX_QUEUED_EVENT, INBOX_READ_EVENT, INPUT_DELIVERED_EVENT, INBOX_WITHDRAWN_EVENT, DECISION_ANSWERED_EVENT];

/**
 * What this turn is answering: the user's own message if it took one in, and
 * otherwise whatever began it. `messageId` names an earlier one of the user's,
 * here or in the project's own conversation.
 */
function lessonSource(conversationId: string, messageId?: string): { seq: number; byUser: boolean; conversationId?: string } | null {
  let began = 0;
  for (const { seq, data } of iterateEventsNewestFirst(conversationId, ['input:sent'])) {
    if ((data as { source?: string }).source === 'command') continue;
    began = seq;
    break;
  }
  const messagesIn = (id: string): ReturnType<typeof usersMessages> => usersMessages(getEvents(id, { types: TALK }) as unknown as SessionEvent[]);
  const messages = messagesIn(conversationId);
  if (messageId) {
    const named = (all: ReturnType<typeof usersMessages>): boolean => all.some((message) => message.messageId === messageId && message.readAt !== null);
    const seq = Number(messageId.slice(2));
    if (named(messages)) return { seq, byUser: true };
    // A worker mostly hears the user's feedback from its coordinator, whose log has the message itself.
    const front = ConversationService.getInstance().getConversation(conversationId)?.pickedUpFrom;
    return front && named(messagesIn(front)) ? { seq, byUser: true, conversationId: front } : null;
  }
  const answering = messages.filter(({ readAt }) => readAt !== null && readAt >= began).sort((a, b) => a.readAt! - b.readAt!).at(-1);
  return answering ? { seq: Number(answering.messageId.slice(2)), byUser: true } : began ? { seq: began, byUser: false } : null;
}

/**
 * The message of the user's that says this, in whole sentences, here or in the
 * project's own conversation, where a worker's feedback mostly begins. None
 * when several do: "yes, do that" is about whatever it answered.
 */
function whereSaid(conversationId: string, said: string): { seq: number; byUser: true; conversationId?: string } | null {
  const front = ConversationService.getInstance().getConversation(conversationId)?.pickedUpFrom;
  for (const id of [conversationId, ...(front ? [front] : [])]) {
    const recent: SessionEvent[] = [];
    for (const event of iterateEventsNewestFirst(id, TALK)) if (recent.push(event as unknown as SessionEvent) === SAID_WITHIN) break;
    const [found, another] = usersMessages(recent.reverse()).filter(({ text }) => quotes(text, said));
    if (another) return null;
    if (found) return { seq: Number(found.messageId.slice(2)), byUser: true, ...(id === conversationId ? {} : { conversationId: id }) };
  }
  return null;
}

export interface NewLesson {
  kind: ItemKind;
  text: string;
  because?: string;
  /** A path or a web address. */
  reference?: string;
  scope?: ItemScope;
  messageId?: string;
  /** The user's own words. Kept as theirs only where a message of theirs has them. */
  said?: string;
  /** They meant it for work like this, and not for the one piece of work. */
  lasting?: boolean;
  /** What it takes the place of. */
  replaces?: string;
}
export type LessonOutcome = Learned | { status: 'refused'; code: 'no-source' | 'not-found'; reason: string };

/** A file in the repository is there for all its work. Anything told of the user stays in its project unless sharing it is asked for. */
const reach = ({ kind, scope }: NewLesson): ItemScope => scope ?? (kind === 'reference' ? 'repo' : 'project');

export function learnLesson(conversationId: string, lesson: NewLesson): LessonOutcome {
  const quoted = lesson.said && !lesson.messageId ? whereSaid(conversationId, lesson.said) : null;
  const source = quoted ?? lessonSource(conversationId, lesson.messageId);
  if (!source) {
    return { status: 'refused', code: 'no-source', reason: lesson.messageId ? `${lesson.messageId} is not a message of the user's that this session has read` : 'this session has not been sent anything yet' };
  }
  const { text, because, reference, said, lasting, replaces } = lesson;
  const outcome = learn(conversationId, {
    kind: lesson.kind, text, source, scope: reach(lesson),
    ...(because ? { because } : {}),
    ...(said ? { said } : {}), ...(lasting ? { lasting } : {}), ...(replaces ? { replaces } : {}),
    ...(reference ? { reference: /^https?:\/\//.test(reference) ? { url: reference } : { path: reference } } : {}),
  });
  if (outcome.status !== 'refused') {
    noteLearned(conversationId, outcome.item, outcome.status === 'learned' ? 'new' : 'again');
    void writeGists(outcome.item.id);
  }
  return outcome;
}

/** Learning is being shown it: the words are this session's own, so it isn't reminded of them next turn. */
function noteLearned(conversationId: string, item: CharacterItem, how: CharacterLearnedData['how']): void {
  write(conversationId, CHARACTER_LEARNED_EVENT, { characterId: item.characterId, itemId: item.id, kind: item.kind, how } satisfies CharacterLearnedData);
  noteOffered(conversationId, how === 'retired' ? offered(item.characterId, [], [item.id]) : offered(item.characterId, [item]));
}

export type ItemChange = { do: 'used' } | { do: 'again'; messageId?: string } | { do: 'retire'; because: string; replacedBy?: string };

/** The same thing again, a use of it, or that it turned out wrong. Null when there is no such thing here, and `kept` when the user's own words stand. */
export function changeItem(conversationId: string, itemId: string, change: ItemChange): CharacterItem | 'kept' | null {
  const item = theirs(conversationId, itemId);
  if (!item) return null;
  if (change.do === 'used') {
    consulted(conversationId, item, 'applied');
    return theirs(conversationId, itemId);
  }
  if (change.do === 'retire') {
    if (!retire(itemId, conversationId, change.because, change.replacedBy)) return 'kept';
    noteLearned(conversationId, item, 'retired');
    return item;
  }
  const source = lessonSource(conversationId, change.messageId);
  if (!source) return null;
  reinforce(itemId, conversationId, source);
  const now = theirs(conversationId, itemId) ?? item;
  noteLearned(conversationId, now, 'again');
  return now;
}
