/**
 * What is worth remembering of somebody's work, for their sheet: a particular
 * thing they did, what came of it and through whom, and what they have chosen
 * to do on separate pieces of work.
 *
 * It is read out of finished work by a model, off to the side, and kept only
 * when it rests on words copied exactly from a report. It is for the user. It
 * is never put to an agent, and plays no part in who gets what work. Most work
 * leaves nothing here, which is no judgement on it.
 *
 * All of it belongs to one project and is read only from there.
 */
import type { ItemSource, Trait } from './character.js';

/** What an entry can be illustrated with, and when it fits. The scenes draw each of these. Only for work that is about the thing itself. */
export const PICTURES = {
  screen: 'how something looks on a desktop, or in a picture viewer',
  phone: 'how something looks or behaves on a phone screen',
  letter: 'a question, reply or message somebody reads or answers',
  envelope: 'what is private, and what others may see',
  bell: 'notifications and alerts',
  stopwatch: 'how long something takes, measured',
  hourglass: 'waiting, queues and time limits',
  drawers: 'stored records, a database, looking something up',
  list: 'a list, its order, and what is in it or left out',
  ledger: 'figures, counts, costs and accounts',
  signpost: 'finding the way: navigation, links and going back',
  note: 'a document, note or piece of writing',
  nametag: 'what somebody or something is called',
  taps: 'where a tap or click lands, and what it sets off',
  retry: 'something tried again and again, or that happens only sometimes',
  tray: 'a pile of things to be dealt with, or jobs being run',
  board: 'a board, or who is working on what',
  questions: 'choices put to the user',
  lens: 'tracking a fault down to its cause',
  scales: 'weighing one version or option against another',
  chart: 'a result measured over many cases',
  lock: 'signing in, permission',
} as const satisfies Record<string, string>;
export type Picture = keyof typeof PICTURES;

/** Drawings that stand beside a habit no `Trait` is about, and what each means. */
export const HABIT_MARKS = {
  'plumb-line': 'checks a claim against something independent',
  calipers: 'measures before deciding',
  'spirit-level': 'says plainly what is weak or went wrong, their own work included',
  compass: 'keeps to how the thing will really be used',
  lantern: 'follows something odd past the first explanation',
  'tuning-fork': 'tries the awkward cases',
  abacus: 'works a result out a second way',
  'balance-scales': 'compares alternatives before choosing',
  chisel: 'takes small faults or excess out, one by one',
} as const satisfies Record<string, string>;
export type HabitMark = Trait | keyof typeof HABIT_MARKS;

/** Words copied exactly from what somebody wrote, and where they wrote them. */
export interface Quote {
  text: string;
  /** Who wrote it, by name. */
  by: string;
  at: number;
  source: ItemSource;
}

/** Another of the cast, as the sheet draws and opens them. `conversationId` is their session in this project. */
export interface JournalPerson { characterId: string; name: string; look: number | null; figure?: number; conversationId: string }

/** The assignment something happened in. `messageId` is where it began, or null for the top. */
export interface JournalWork { conversationId: string; messageId: string | null; title: string | null }

/**
 * Something that came later of an entry.
 *
 * `carried-on`: somebody else worked from it, and says or was told so.
 * `live`: it reached the people it was for.
 * `followed-up`: the same person took it further.
 * `used-again`: a lesson they wrote down here was put to use by them in later work.
 * `replaced`: it was undone, or something else took its place. It outranks what came before.
 */
export interface JournalAfter {
  id: string;
  kind: 'carried-on' | 'live' | 'followed-up' | 'used-again' | 'replaced';
  at: number;
  /** Who did it, whoever's sheet this is. */
  who: JournalPerson;
  /** Their own entry about it, to open on their sheet. */
  entryId: string | null;
  /** One sentence on what they did, with no name at the front of it. */
  line: string;
  quote: Quote;
  work: JournalWork;
}

export interface JournalEntry {
  /** `j:…`. Forgotten and restored by `/characters/:id/items/:itemId` like a note, and once forgotten never written again. */
  id: string;
  /** When it was reported. */
  at: number;
  /** What the work was about, in one to four words. */
  title: string;
  /** What happened, in one sentence that says who. */
  line: string;
  /** The same as one row of a list, with no name in front. */
  short: string;
  /** What the line would mislead without: only a trial, not checked, not theirs. */
  limit: string | null;
  quote: Quote;
  /** Null when nothing fits. Draw nothing for one you don't know. */
  picture: Picture | null;
  /** Whether what is pictured came right, by their own account or by what came after. */
  settled: boolean;
  work: JournalWork;
  /** Oldest first. */
  after: JournalAfter[];
  /** Whose finding this answered, and their entry about it. The other end of a `carried-on`. */
  from: { who: JournalPerson; entryId: string; line: string }[];
  /** Notes they kept in the same assignment (`CharacterItem.id`), still there to be read. */
  notes: string[];
}

/** A choice they have made on three or more separate pieces of work, where the work didn't ask for it. Not a skill, and not a claim that others don't. */
export interface JournalHabit {
  /** `h:…`. Forgotten and restored in the same way. */
  id: string;
  /** One word, such as `Sceptical`. */
  word: string;
  /** Null when none fits: the word then stands without a drawing. */
  mark: HabitMark | null;
  /** What they keep doing, in one sentence with no name in it. */
  because: string;
  /** From at least three separate pieces of work, newest first. */
  moments: { did: string; at: number; quote: Quote; work: JournalWork }[];
}

/** On `CharacterBook`. */
export interface Journal {
  /** The latest there was something to say about comes first. The first is the one to open with. */
  entries: JournalEntry[];
  /** Three at most. */
  habits: JournalHabit[];
}

/** Somebody with a journal in a project, for the list of them: `GET /api/journal/people`. They needn't be in its scene any more. */
export interface JournalOwner {
  who: JournalPerson & { look: number };
  /** When there was last something to say about any of theirs. */
  at: number;
  /** In the order their sheet has them. */
  entries: Pick<JournalEntry, 'id' | 'title' | 'short'>[];
}

/** What writing the journals has cost today, for the header: `GET /api/journal/usage`. */
export interface JournalUsage {
  /** Whether writing is turned on in the settings. */
  enabled: boolean;
  /** All that counts against today's limit, with what is held for a call under way. */
  usd: number;
  limitUsd: number;
  /** How much of `usd` wasn't measured: what is held for a call under way, calls that never said what they used, and trials run by hand. */
  estimatedUsd: number;
  /** Calls today, no longer under way, that never said what they used. They count for the most they could have cost. */
  uncountedCalls: number;
  /** The server's next local midnight. */
  resetsAt: number;
  /** `limit`: the next call could go over today's limit, so it waits for tomorrow. `error`: the last call failed, and is tried again within minutes. */
  paused: { reason: 'limit' | 'error'; since: number; detail?: string } | null;
  /** Finished assignments still to be read. Null until they have been counted. */
  waiting: number | null;
  checkedAt: number;
}
