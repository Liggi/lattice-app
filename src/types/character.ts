/**
 * Who a conversation is with, as somebody you get to know: where they
 * started, a habit of their own and something they keep from work done
 * together. It is the same person before and after a solo session becomes a
 * project. What they look like is `Place.crew` (utils/project-places.ts).
 */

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

export interface CharacterItem {
  id: string;
  characterId: string;
  kind: ItemKind;
  /** Their own account of it. Away from home, only as much as `othersSee`: a file's name, or what the user said. */
  text: string;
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
 * How somebody works, from what they did in their recent turns of work and
 * never from their own say-so. `meticulous`: checked after the last change.
 * `observant`: looked at a picture of the result. `persistent`: a check failed,
 * and they changed something until it passed. `resourceful`: went to a skill,
 * the web or earlier work. `collaborative`: wrote to a colleague, other than
 * whoever they work for and those who work for them. `inquisitive`: asked
 * instead of assuming. `self-critical`: got a second opinion on their own work.
 *
 * It takes several turns, on more than one occasion, and as much of it as
 * others in the same role. It goes again as their work changes. It describes
 * them to the user, and is never put to an agent.
 */
export const TRAITS = ['meticulous', 'observant', 'persistent', 'resourceful', 'collaborative', 'inquisitive', 'self-critical'] as const;
export type Trait = (typeof TRAITS)[number];

/** What the scenes need of each person, served for everybody in the project with `GET /conv/:id/workers`. */
export interface PersonBrief {
  characterId: string;
  /** Theirs for good, in every project, and nobody else's. It says nothing of what they are working on. The user can change it. */
  name: string;
  /** Which of the thirteen they look like, in every project. Draw them by this and not by their station's look. */
  look: number;
  habit: Habit;
  belongings: { id: string; kind: BelongingKind }[];
  /** Three at most, what sets them apart most first. None until there is work to tell by. */
  traits: Trait[];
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
  /** The same as `traits`. `because` says how often, and nothing about what the work was. `sources` are only from this project. */
  traitDetails: { id: string; trait: Trait; because: string; since: number; sources: ItemSource[] }[];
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
