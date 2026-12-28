/**
 * Who a conversation is with, as somebody you get to know: where they
 * started, a habit of their own and something they keep from work done
 * together. It is the same person before and after a solo session becomes a
 * project. What they look like is `Place.crew` (utils/project-places.ts).
 */
import type { Journal, JournalHabit } from './journal.js';

/** What they do when there is nothing to do. The scenes draw each of these, in the harbour and on the Moon. */
export const HABITS = ['spyglass', 'tea', 'whittle', 'harmonica', 'juggle'] as const;
export type Habit = (typeof HABITS)[number];

/**
 * The exchange a keepsake is from. It points at the message and holds nothing
 * of what was said. `because` says what happened, not that anybody liked it:
 * the user made a decision, or files were changed and the user wrote back.
 */
export interface Keepsake {
  because: 'decided' | 'made';
  /** The user's message in that exchange, as the page names it (`h-<seq>`). */
  messageId: string;
  seq: number;
  at: number;
}

export interface Character {
  /** The person (`PersonBrief`), who may have been in other conversations before this one. */
  characterId: string;
  conversationId: string;
  role: 'solo' | 'coordinator';
  /** `camp` was a solo session first, or still is one. `founded` was a project from the start. */
  origin: 'camp' | 'founded';
  startedAt: number;
  /** When a solo session was made a project. */
  promotedAt: number | null;
  habit: Habit;
  keepsake: Keepsake | null;
  /** Whether `POST /:id/promote` would make it a project. */
  canPromote: boolean;
}

export type PromotionResult =
  | { status: 'promoted' | 'unchanged'; character: Character }
  | { status: 'refused'; code: 'not-found' | 'works-for-another' | 'read-only'; reason: string };

// ---------------------------------------------------------------------------
// The person, who outlasts any one conversation
//
// A character is somebody; a conversation is one sitting with them. When they
// come back it is usually a new agent session that has none of the old one's
// context, and all it has of the past is the items below. `returned` says
// which of the two it is.
// ---------------------------------------------------------------------------

/**
 * What somebody can know. `reference` is material they work from and points at
 * the living file. `ruled-out` is an explanation they found to be wrong, and
 * `finding` how something turned out to work. `preference` is what the user
 * wanted, once or from then on (`lasting`). `memory` is a particular thing that
 * happened with the user.
 */
export const ITEM_KINDS = ['reference', 'ruled-out', 'finding', 'preference', 'memory'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/**
 * Who may be told. `project` is the coordinator and those who work for it, or
 * the one solo session, and is where everything an agent puts in its own words
 * stays. `repo` is any session in the same git repository, its other checkouts
 * included: a file in it, by name alone, or a lasting preference, in the
 * user's very words alone.
 * `anywhere` is for the user's own skills and guidance, by name alone, which
 * every session can open already. Only the user can share more than that.
 */
export const ITEM_SCOPES = ['project', 'repo', 'anywhere'] as const;
export type ItemScope = (typeof ITEM_SCOPES)[number];

/**
 * How what an item rests on compares with when they last looked at it.
 * `changed` and `missing` are of its file: the item is not to be taken as true
 * until that has been looked at again. An item with no file is `current` until
 * it is corrected or replaced. `unchecked` is a web address.
 */
export type ItemState = 'current' | 'changed' | 'missing' | 'unchecked';

/** A message or event in a conversation. Only ever given for one that belongs to the project it is read from. */
export interface ItemSource {
  conversationId: string;
  seq: number;
  /** As the page names it, `h-<seq>`. */
  messageId: string;
  /** Whether this was the user's own message. */
  byUser: boolean;
}

export interface ItemReference {
  /** Exactly one of these. The path is where it is for whoever is reading: in their own checkout if it is there. */
  path?: string;
  url?: string;
  /** The file's own name for people, or the skill's. */
  title: string;
  image: boolean;
}

/** What a long note comes to, for the row it has in the sheet. Written from the note by a model, and never put to an agent in its place. */
export interface NoteGist {
  text: string;
  /** What `text` would mislead without: one judge, not tried for real, only in one setup. */
  limit: string | null;
}

export interface CharacterItem {
  id: string;
  characterId: string;
  kind: ItemKind;
  /** Their own account of it. Away from home, only as much as `othersSee`: a file's name, or what the user said. */
  text: string;
  /** Null for a short one, for one that hasn't been written, and wherever `text` isn't the whole note. */
  gist: NoteGist | null;
  /** What the user said, in whole sentences found in the message it is from. Null at home means `text` is only how it was understood. Away from home it is given only when it is what `othersSee`. */
  said: string | null;
  /** The user wants it from then on. False is for that one time, and is an example and no more. Only a preference can be. */
  lasting: boolean;
  /** Why they have it. Null when it is read from another project. */
  because: string | null;
  /** The assignment they learned it in. Null when it is read from another project. */
  on: { conversationId: string; title: string | null } | null;
  scope: ItemScope;
  /** Whether it is from the project it is being read in. Only there can its scope be changed. */
  home: boolean;
  /** What `scope` lets the other projects in it read. Away from home, only one that is `words` can be reworded or forgotten. */
  othersSee: 'nothing' | 'name' | 'said' | 'words';
  state: ItemState;
  reference: ItemReference | null;
  /** Empty when it is read from another project. */
  sources: ItemSource[];
  /** The user put the words right, or how long it holds. Nothing the character does changes it. */
  corrected: boolean;
  /** A preference heard on more than one occasion, or anything that was put to use in a later piece of work. Not a count. */
  established: boolean;
  learnedAt: number;
  updatedAt: number;
  /** When it was last opened or applied, as opposed to being on offer. Null if it never was. */
  usedAt: number | null;
}

/** What the scenes dress somebody with, while they know something of that kind that may be read from here. */
export const BELONGINGS = ['sketchbook', 'casebook', 'checklist', 'album'] as const;
export type BelongingKind = (typeof BELONGINGS)[number];
export const BELONGING_FOR: Readonly<Record<ItemKind, BelongingKind>> = {
  reference: 'sketchbook', 'ruled-out': 'casebook', finding: 'casebook', preference: 'checklist', memory: 'album',
};

/**
 * What has kept happening in somebody's recent work, from what they did and
 * never from their own say-so. It is a record of that work, and not a
 * personality: agents on the same model were found to keep no habits of their
 * own once the job and the context had changed (26 December 2026).
 *
 * The first seven are all that a page from before there were more can draw,
 * so they alone go in `PersonBrief.traits`.
 *
 * It takes several turns, over more than one assignment or day, and clearly
 * more of it than others do in the same role on the same model. It goes again
 * as their work changes. It is for the user, and is never put to an agent.
 */
export const FIRST_TRAITS = ['meticulous', 'observant', 'persistent', 'resourceful', 'collaborative', 'inquisitive', 'self-critical'] as const;
export const TRAITS = [...FIRST_TRAITS,
  'methodical', 'practical', 'experimental', 'tidy', 'studious', 'protective', 'cautious', 'concise', 'talkative',
  // Only of whoever leads a project. A worker who shows a picture has nearly always looked at it, which is `observant`, and changing the code is a worker's job.
  'illustrative', 'discerning', 'hands-on', 'connecting', 'steady',
] as const;
export type Trait = (typeof TRAITS)[number];
/** Those told by the chances leading gives somebody (a report, a message to a worker, work to hand out), and not by their turns. */
export const LEADS_BY = ['discerning', 'connecting', 'steady'] as const satisfies readonly Trait[];
export type LeadsBy = (typeof LEADS_BY)[number];
/**
 * All that whoever leads a project can earn: those that told 264 of them apart
 * better than the same work dealt out among them at random did (26 December
 * 2026). Most of how they do the work itself did not, since it is for others
 * to do, nor did how often they wrote back after a report or looked up earlier
 * work before handing some out. A session of somebody's own
 * that is made a project keeps what it earned for as long as those turns are
 * among the last few.
 */
export const LEADERS: readonly Trait[] = ['resourceful', 'collaborative', 'inquisitive', 'illustrative', 'hands-on', ...LEADS_BY];

export interface TraitDetail {
  id: string;
  trait: Trait;
  because: string;
  since: number;
  sources: ItemSource[];
  /** The `JournalEntry` written of one of the times it counts, where the entry's own words show it. Absent when there is none, which is most of the time. */
  example?: string;
}

/** What the scenes need of each person, served for everybody in the project with `GET /conv/:id/workers`. */
export interface PersonBrief {
  characterId: string;
  /** Theirs for good, in every project, and nobody else's. It says nothing of what they are working on. The user can change it. */
  name: string;
  /** One of the first thirteen, for a client that has no more than those. Draw them by `drawnAs`, and not by their station's look. */
  look: number;
  /** Who of the whole cast they look like, in every project. Absent for somebody first seen while there were thirteen, who is still their `look`. */
  figure?: number;
  habit: Habit;
  belongings: { id: string; kind: BelongingKind }[];
  /** Three at most, what sets them apart most first. None until there is work to tell by. Absent from a server that has only `traits`. */
  knownFor?: Trait[];
  /**
   * What they keep choosing to do, in this project: three at most, the same as
   * `CharacterBook.journal` has. Absent until their work here has been read,
   * and empty when it was and nothing kept happening: `knownFor` stands in both.
   */
  habits?: Pick<JournalHabit, 'word' | 'mark'>[];
  /** Those of `knownFor` that are in `FIRST_TRAITS`, for a page that can draw no others. */
  traits: (typeof FIRST_TRAITS)[number][];
  /**
   * Null for somebody new. `sameSession` is an agent session that was put away
   * and picked up again, with its own context. Otherwise it is somebody
   * familiar in a new one. `since` is when they were last here or anywhere.
   */
  returned: {
    since: number;
    sameSession: boolean;
    /** They have worked with whoever leads this project before, here or elsewhere. */
    together: boolean;
    /** Back for work they had done, and with none of what they had kept (`cameWithNothing` in people.ts). */
    withNothing?: boolean;
  } | null;
  /** The last thing they opened or applied, of what may be read from here. Never what was only on offer. */
  used: { kind: BelongingKind; at: number; state: ItemState } | null;
}

/** One assignment: a worker's task, or the whole of a session of somebody's own. */
export interface Experience {
  conversationId: string;
  /** Where in it this started, or null for the top. */
  messageId: string | null;
  title: string | null;
  role: 'solo' | 'coordinator' | 'worker';
  from: number;
  to: number | null;
  /** They are on it now. */
  current: boolean;
  /** When a session of their own was made a project. */
  promotedAt: number | null;
  /** What came of it, as the title of their last report on it says, and that report. */
  result: { text: string; source: ItemSource } | null;
}

/** Everything about somebody that may be read from one conversation: `GET /characters/:characterId?from=<conversationId>`. */
export interface CharacterBook extends PersonBrief {
  metAt: number;
  /** What is worth remembering of their work in this project (types/journal.ts). Null until it has been read. */
  journal?: Journal | null;
  /** The same as `knownFor`. `because` says how often and over how much, and nothing about what the work was. `sources` are only from this project. */
  knownForDetails?: TraitDetail[];
  /** The same as `traits`. */
  traitDetails: TraitDetail[];
  /**
   * What they have worked on in this project, newest first. `total` is how much
   * there is; `GET …/experience?offset=` has the rest. `elsewhere` is all that
   * is said of other projects: how many, and between when. `to` is null while
   * they are still in one.
   */
  experience: { total: number; entries: Experience[]; elsewhere: { projects: number; from: number; to: number | null } | null };
  /** What they know, newest first and without what has been replaced. `GET …/items?offset=` has the rest. */
  learned: { total: number; entries: CharacterItem[] };
}

/** What is in a reference now. `text` is absent for a picture, a folder, a web address and anything missing. */
export interface ItemMaterial {
  state: ItemState;
  reference: ItemReference;
  text?: string;
  /** For a folder. */
  names?: string[];
  modifiedAt: number | null;
}

export interface Lesson {
  kind: ItemKind;
  text: string;
  because?: string;
  reference?: { path: string } | { url: string };
  /** `project` unless given. Wider than it is allowed to be is narrowed, never refused. */
  scope?: ItemScope;
  /** The user's own words for it. Dropped unless they are whole sentences of the user's message in `source`. */
  said?: string;
  /** The user said it holds from then on. Needs `said`, and is only for a preference. */
  lasting?: boolean;
  /**
   * An item this takes the place of, at the same moment. It is left alone when
   * the user put it right or had it forgotten, when it is of another kind or
   * from another project, and when it is what the user said and this isn't
   * something they said since.
   */
  replaces?: string;
  /** What it came from: an event in this conversation, or in another of the same project. `byUser` is checked against the log. */
  source: { seq: number; byUser: boolean; conversationId?: string };
}
export type Learned =
  /** `replaced` is whether `Lesson.replaces` was. */
  | { status: 'learned' | 'known'; item: CharacterItem; replaced: boolean }
  | { status: 'refused'; code: 'forgotten' | 'secret' | 'no-reference' | 'empty' | 'not-found'; reason: string };

/**
 * `offered` is only that it was in front of them. `opened` is that they read
 * the material, and `applied` that the work went by it.
 */
export type ItemUse = 'offered' | 'opened' | 'applied';

/** Somebody with something to go by that may be read from where they are wanted, and it. Best fit first. */
export interface Candidate {
  characterId: string;
  name: string;
  /** Null for somebody nobody has seen drawn yet. */
  look: number | null;
  /** Not in any other session that is still out. */
  free: boolean;
  /** Their latest sitting in this project, if there was one. */
  lastConversationId: string | null;
  lastHereAt: number | null;
  /** The items that fit, best first, and the words they have in common with the work. */
  items: { item: CharacterItem; words: string[] }[];
}
