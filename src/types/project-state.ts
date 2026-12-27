/**
 * Project state — what a coordinator has decided, as opposed to what it has
 * done. The worker roster, reports and questions are derived from worker
 * events the server writes; this is the half only the coordinator can
 * supply: the outcome it is working towards, the decisions taken, the
 * threads still open, and what the current turn is doing.
 *
 * Each note is a `project:noted` event in the coordinator's own log,
 * written when it runs `lattice session note`. The state is a fold over
 * those events, so it survives compaction and restarts the same way the
 * roster does, and the send route can put it back in front of the
 * coordinator after a compaction (see `context-compaction.ts`).
 *
 * An open thread is more than its text. It carries who owns it, what
 * advances it, and what it is waiting on, because prose cannot be queried:
 * threads that named their owners in English linked nothing to the worker
 * on them, and no check could answer "which ready work has nobody on it". The
 * thread's id is the seq of the `open` note that created it and never
 * changes, so an `update` keeps the thread's identity and its original text
 * as the intended outcome.
 *
 * A worker's report or question is pending coordinator attention from the
 * moment it is written until a thread transition accounts for that exact
 * event. Delivering it into a turn is not handling it, and neither is a
 * `--now` note: the old check only noticed a turn that wrote *no* note at
 * all, so an ignored report passed while an unrelated `--now` satisfied it.
 * What discharges an event is named in `foldProjectState` below.
 *
 * The state separates what is currently true from what once was. Decisions
 * are append-only events, but a decision a later one replaces — named by seq,
 * never guessed from prose — leaves the active set and is kept in `retired`
 * with what took it out. Closed threads and pre-accounting reports are held
 * the same way. That split is what makes one projection small enough to put
 * in front of every turn: front's own record folded to 58 decisions and 49
 * historical reports, 24KB, and the active half of it is a fraction of that.
 *
 * `priority` is the durable counterpart to `now`. `now` describes a turn and
 * is cleared when it ends; a priority is the work the project is on, and it
 * survives the turn, a compaction and a cold resume.
 *
 * Shared by the server (writer, `/project` endpoint, restore block,
 * orientation), the web client (Project block in the coordinator panel) and
 * the orientation reviewer (which reads `open`, `attention` and `revision`
 * and writes no notes of its own), so no dependencies.
 */


export const PROJECT_NOTED_EVENT = 'project:noted';
/** The user sent the project a message from the composer (`noteUserSent`). */
export const USER_SENT_EVENT = 'user:sent';
/** The server put a state nudge in front of an input; counted so the discipline can be measured. */
export const PROJECT_NUDGED_EVENT = 'project:nudged';
/**
 * Every event type `foldProjectState` reads. A coordinator's log is mostly
 * streamed content (35k of the canary coordinator's 38.6k events), so the
 * server reads only these rather than parsing the whole log for each fold.
 */
export const PROJECT_FOLD_EVENT_TYPES = [
  PROJECT_NOTED_EVENT, PROJECT_NUDGED_EVENT, 'turn:end', USER_SENT_EVENT,
  'worker:started', 'worker:reassigned', 'worker:asked', 'worker:answered', 'worker:reported', 'worker:moved',
] as const;

export const PROJECT_NOTE_KINDS = [
  'outcome', 'decision', 'open', 'update', 'close', 'now', 'accounting', 'reconcile', 'priority', 'retire', 'park', 'unpark', 'rank',
  'story',
] as const;

/**
 * The longest account of where a project stands that a note may carry. Asked
 * where things stand, coordinators answered in 141 to 657 words (31 times in 7
 * projects, 7–13 Nov 2026); the account is meant to be read at a glance.
 */
export const STORY_MAX_WORDS = 120;

/** Words as the limit counts them. */
export function storyWordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Thread changes since the story was written after which it is due a rewrite:
 * any thread closing, or this many opened, parked or brought back.
 */
export const STORY_STALE_AFTER_THREAD_CHANGES = 3;

/**
 * How long an open thread or the priority can go untouched before the
 * coordinator is shown it again and asked to close, park or keep it. Finished
 * threads were found to close at the report or never (26 Sep: every project's
 * median gap from last report to close was 0h, while 11 of 45 open threads were
 * finished and untouched for up to 105h), so the list is what brings the rest back.
 */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;


/** What a coordinator found when it looked at a report written before accounting existed. */
export const RECONCILE_DISPOSITIONS = ['handled', 'superseded', 'open'] as const;
export type ReconcileDisposition = (typeof RECONCILE_DISPOSITIONS)[number];
export type ProjectNoteKind = (typeof PROJECT_NOTE_KINDS)[number];

/** Who is to move a thread next. `external` is anyone outside this project (a review, another team). */
export type ThreadOwner =
  | { kind: 'coordinator' }
  | { kind: 'user' }
  | { kind: 'worker'; worker: string }
  | { kind: 'external'; who: string };

export const THREAD_WAIT_KINDS = ['worker', 'decision', 'dependency', 'resource'] as const;
export type ThreadWaitKind = (typeof THREAD_WAIT_KINDS)[number];

/**
 * Why a thread is not ready. A `worker` wait names the worker, so it can be
 * checked against the roster; the rest are the coordinator's own words and
 * are context, not proof that the thing waited on has resolved. A
 * `dependency` on another thread of the same project may name it.
 */
export interface ThreadWait {
  kind: ThreadWaitKind;
  text: string;
  worker?: string;
  thread?: number;
}

export interface ProjectNotedData {
  kind: ProjectNoteKind;
  text: string;
  /** Whose call a decision was; the coordinator's unless it says otherwise. */
  by: 'coordinator' | 'user';
  /**
   * For `outcome`: the project's short name, as the coordinator wrote it with
   * the outcome. For `open` and `update`: the thread's short name, which the
   * user's panel puts beside its label so two threads at the same step can be
   * told apart ("Repetition check").
   */
  name?: string;
  /** For `update` and `close`: the seq of the `open` note, which is the thread's id. */
  ref?: number;
  /** For `open` and `update`. Absent means unchanged; `waitingOn: null` means ready. */
  owner?: ThreadOwner;
  nextAction?: string;
  waitingOn?: ThreadWait | null;
  /** Workers this thread is being carried by; added to whatever it already has. */
  workers?: string[];
  /** For `update`, `close` and `reconcile`: seqs of the worker events this note accounts for. */
  addresses?: number[];
  /** For `reconcile`: what the coordinator found when it looked at those events. */
  disposition?: ReconcileDisposition;
  /**
   * For `decision` and `retire`: the seqs of the decisions this note takes out
   * of the active set. Named, never inferred — a correction says which
   * instruction it replaces, so no later reader has to work out from prose
   * which of two contradictory decisions still binds.
   */
  supersedes?: number[];
  /**
   * For `open` and `update`: the thread's next step in a few words, as the
   * user's panel lists it ("Publish 0.4.1?"). For a `park` or `unpark` the
   * user made from the panel, the name the thread had there, so the line in
   * the thread says what was dismissed.
   */
  label?: string;
  /**
   * For `open` and `update`: what the user is asked, written for them in
   * full: the context they need and each question. Required when the note
   * makes the thread the user's and waiting on a decision. Retired: only
   * notes written before `lattice ask` became the one way to ask carry it.
   */
  ask?: string;
  /** For `rank`: open thread ids in the user's order of priority, most important first. */
  order?: number[];
  /** The question card this note went with (`decisions.ts`), whose own line in the thread says what happened. */
  withDecision?: string;
  /** For `park`: the server parked it because the user's ask went unanswered (`ask-decay-watch.ts`). */
  decayed?: boolean;
  /** For `open` and `update`: where the evidence for this thread is, added to what it already has. */
  evidence?: string[];
  /** For `open`: the thread this one was moved from, in another project (`session move-thread`). */
  movedFrom?: { coordinator: string; thread: number };
  /** For `close`: the thread this one became in the project it was moved to. */
  movedTo?: { coordinator: string; thread: number };
}

export interface ProjectDecision {
  seq: number;
  at: number;
  text: string;
  by: 'coordinator' | 'user';
}

/** A decision a later note replaced or retired. Kept, with what took it out. */
export interface RetiredDecision extends ProjectDecision {
  /** Seq of the `decision` that replaced it or the `retire` that withdrew it. */
  retiredBy: number;
  retiredAt: number;
  /** What that note said — the replacement's text, or the reason for the retirement. */
  reason: string;
}

/**
 * The one piece of remaining work this project is on. Unlike `now`, which
 * describes a turn and is cleared at its end, a priority outlives the turn
 * that set it: it is what the project session should still be working
 * towards after a compaction or a cold resume. A later `priority` note
 * replaces it, and closing the thread it names clears it.
 */
export interface ProjectPriority {
  seq: number;
  at: number;
  text: string;
  /** The open thread it concerns, when it names one. */
  thread: number | null;
}


/** A report or question from a worker, as it stands against the thread it came in on. */
export interface ThreadEvent {
  seq: number;
  at: number;
  kind: 'question' | 'report';
  worker: string;
  addressed: boolean;
  /** A locator, not the substance: read the event at `seq` for the full text. */
  firstLine: string;
}

export interface ProjectOpenThread {
  seq: number;
  at: number;
  /** What this thread is for, as written when it opened; an update does not replace it. */
  text: string;
  /**
   * Where the work has actually got to, as the last update that said so left
   * it. The intended outcome is `text` and does not move; this does. Without
   * it, "built but not integrated" had to be guessed from the next action.
   */
  summary: string | null;
  /** Where to look for what established the summary: a branch, a commit, a report seq. */
  evidence: string[];
  /** The next step in a few words for the user's panel; null until the coordinator writes one. */
  label: string | null;
  /**
   * What the user is asked, in full, as the opened row in Your calls shows
   * it. Cleared when the owner or wait changes, so an ask never outlives the
   * hand-over it was written for.
   */
  ask?: string;
  /** What the thread is about in a few words, shown with its label; null until the coordinator writes one. */
  name: string | null;
  /** null when the thread has never been reconciled — prose from before ownership was recorded. */
  owner: ThreadOwner | null;
  nextAction: string | null;

  /** null means ready: nothing is blocking it. */
  waitingOn: ThreadWait | null;
  workers: string[];
  events: ThreadEvent[];
  /** Timestamp of the last note that touched this thread. */
  updatedAt: number;
  /**
   * When the current owner and wait were set: the note that last changed
   * either, or wrote a new ask. Notes that only move the summary or next
   * action leave it, so it is how long the thread has waited on whoever it
   * waits on now.
   */
  waitingSince: number;
  /**
   * Set while the thread is parked: kept, not being worked, and out of the
   * user's remaining-work list and the stale list until it is unparked.
   * `decayed` when the server parked it because the user left its ask
   * unanswered; unparking it brings it back (an old `--ask` note also did).
   */
  parked?: { at: number; reason: string; by: 'coordinator' | 'user'; decayed?: true };
  /** Set on a closed thread. */
  closedAt?: number;
  resolution?: string;
}

/** A worker event no thread transition has accounted for yet. Oldest first. */
export interface PendingAttention {
  seq: number;
  at: number;
  kind: 'question' | 'report';
  worker: string;
  /** The thread the worker was on when it wrote this; null when it was on none. */
  thread: number | null;
  firstLine: string;
  /**
   * When this started waiting. Its own time, except for a pre-boundary event
   * a coordinator reconciled as still needing work, where it is the time of
   * that reconciliation — so age is counted from when it became someone's
   * problem, not from when it was written.
   */
  since: number;
  /** Set only on a historical event reconciled back into attention. */
  reconciledAt?: number;
}

/**
 * The project's own account of where it stands: what it set out to do, what
 * was learned on the way, where that leaves it and what is next. Replaced
 * whole by each `story` note; the coordinator keeps it current.
 */
export interface ProjectStory {
  seq: number;
  at: number;
  text: string;
  /** Threads closed since it was written. */
  closedSince: number;
  /** Threads opened, parked or brought back since it was written. */
  changedSince: number;
}

export interface ProjectState {
  outcome: string | null;
  /** Null until the coordinator writes one. */
  story: ProjectStory | null;
  /**
   * The decisions that still bind, newest last. A decision a later one
   * replaced, or a `retire` note withdrew, is in `retired` instead — so
   * everything reading this state (the panel, a worker's restore block) is
   * reading current instructions rather than a pile that contains both a rule
   * and its correction.
   */
  decisions: ProjectDecision[];
  /** Decisions no longer in force, with what took each one out. History, not a backlog. */
  retired: RetiredDecision[];
  /** The remaining work this project is on now, or null when none has been named. */
  priority: ProjectPriority | null;
  /**
   * Open thread ids in the user's order of priority, as the last `rank` note
   * set it. Threads it does not name come after, in the order they opened.
   */
  rank: number[];
  open: ProjectOpenThread[];
  closed: ProjectOpenThread[];

  /** Worker reports and questions still owed a disposition. */
  attention: PendingAttention[];
  /**
   * Worker reports and questions from before this coordinator started
   * accounting for them. Their disposition is unknown, not neglected: they have
   * no thread because the closures that did dispose of them predate the flag
   * that would have recorded it. They are shown
   * so they can be worked through, and they never raise a nudge or count
   * against a turn.
   */
  historical: PendingAttention[];
  /**
   * Seq of the note that started strict accounting here; null when this
   * coordinator predates it. Written once, either automatically on a new
   * coordinator's first dispatch or by `--account-from-now`, never inferred.
   */
  accountingFrom: number | null;
  /** What the current turn is doing; null once the turn has ended. */
  now: string | null;
  /**
   * The open thread the current turn's `now` note says the coordinator is
   * working on itself (`--now … --thread <id>`); null when the note named none.
   * Evidence for the panel's Track only. Cleared with `now` at turn end, by a
   * later `now` note, and when that thread waits on something, is parked or
   * closes.
   */
  nowThread: number | null;
  /**
   * When the user last sent the project a message, while the coordinator has
   * not yet ended a turn after it; null otherwise. The sidebar's Needs you
   * indicator pauses for asks that waited on the user since before then
   * (`project-needs-you.ts`): the coordinator is acting on the message, and
   * lights again for whatever it still leaves with the user. The panel's
   * Needs you list ignores it.
   */
  answeredBefore: number | null;
  /** How many times the server has had to ask for the state to be noted. */
  nudges: number;
  /**
   * Seq of the newest note or worker event folded in. A cursor for anything
   * watching this state (the orientation reviewer polls it). Events a
   * reviewer writes into the same log are not notes or worker events, so
   * they do not move it.
   */
  revision: number;
}

export interface ProjectEventLike {
  seq: number;
  type: string;
  timestamp: number;
  data: unknown;
}

export function emptyProjectState(): ProjectState {
  return {
    outcome: null, story: null, decisions: [], retired: [], priority: null, rank: [], open: [], closed: [],
    attention: [], historical: [], accountingFrom: null, now: null, nowThread: null, answeredBefore: null, nudges: 0, revision: 0,
  };
}


function firstLineOf(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? '';
}

function normalizeOwner(owner: unknown): ThreadOwner | null {
  if (!owner || typeof owner !== 'object') return null;
  const candidate = owner as { kind?: string; worker?: unknown; who?: unknown };
  switch (candidate.kind) {
    case 'coordinator': return { kind: 'coordinator' };
    case 'user': return { kind: 'user' };
    case 'worker': return typeof candidate.worker === 'string' && candidate.worker ? { kind: 'worker', worker: candidate.worker } : null;
    case 'external': return typeof candidate.who === 'string' && candidate.who ? { kind: 'external', who: candidate.who } : null;
    default: return null;
  }
}

function normalizeWait(wait: unknown): ThreadWait | null {
  if (!wait || typeof wait !== 'object') return null;
  const candidate = wait as Partial<ThreadWait>;
  if (!candidate.kind || !(THREAD_WAIT_KINDS as readonly string[]).includes(candidate.kind)) return null;
  if (typeof candidate.text !== 'string') return null;
  return {
    kind: candidate.kind,
    text: candidate.text,
    ...(typeof candidate.worker === 'string' && candidate.worker ? { worker: candidate.worker } : {}),
    ...(typeof candidate.thread === 'number' ? { thread: candidate.thread } : {}),
  };
}

/** Apply the structured half of an `open` or `update` note to a thread. True when it wrote a new ask. */
function applyThreadFields(thread: ProjectOpenThread, data: Partial<ProjectNotedData>, at: number): boolean {
  let asked = false;
  const waitBefore = JSON.stringify([thread.owner, thread.waitingOn]);
  if (data.owner !== undefined) {
    const owner = normalizeOwner(data.owner);
    if (owner) thread.owner = owner;
  }
  if (typeof data.nextAction === 'string' && data.nextAction.trim()) thread.nextAction = data.nextAction.trim();
  if (typeof data.label === 'string' && data.label.trim()) thread.label = data.label.trim();
  if (typeof data.name === 'string' && data.name.trim()) thread.name = data.name.trim();
  if ('waitingOn' in data) thread.waitingOn = data.waitingOn === null ? null : normalizeWait(data.waitingOn) ?? thread.waitingOn;
  if (JSON.stringify([thread.owner, thread.waitingOn]) !== waitBefore) {
    thread.waitingSince = at;
    delete thread.ask;
  }
  if (typeof data.ask === 'string' && data.ask.trim() && data.ask.trim() !== thread.ask) {
    // A new question is a new wait, even when the coordinator leaves the wait's own text as it was.
    thread.ask = data.ask.trim();
    thread.waitingSince = at;
    asked = true;
  }
  if (Array.isArray(data.workers)) {
    for (const worker of data.workers) {
      if (typeof worker === 'string' && worker && !thread.workers.includes(worker)) thread.workers.push(worker);
    }
  }
  if (Array.isArray(data.evidence)) {
    for (const pointer of data.evidence) {
      if (typeof pointer === 'string' && pointer.trim() && !thread.evidence.includes(pointer.trim())) {
        thread.evidence.push(pointer.trim());
      }
    }
  }
  return asked;
}


/**
 * Fold a coordinator's events (oldest first) into its project state.
 *
 * A worker's report or question is pending until one of three things
 * accounts for that exact event:
 *
 *   - an `update` or `close` note whose `addresses` names its seq;
 *   - a `worker:answered` whose `answers` names its seq — an ordinary
 *     message to a worker does not, because a coordinator also sends
 *     resource updates and pauses, and treating those as answers would be
 *     the same loophole as a generic note;
 *   - closing the thread the worker was attached to when it wrote the
 *     event, which accounts for that thread's events up to the close and
 *     leaves a reused worker's events on other threads pending.
 *
 * Delivery into a turn, a `--now` note, a new `open` note and archiving the
 * worker all leave it pending.
 */
export function foldProjectState(events: readonly ProjectEventLike[]): ProjectState {
  const state = emptyProjectState();
  const threads = new Map<number, ProjectOpenThread>();
  const closedOrder: number[] = [];
  /** Which thread each worker is on right now; an event is attributed to that thread. */
  const workerThread = new Map<string, number>();
  const pending = new Map<number, PendingAttention>();
  /**
   * Worker events written before accounting was switched on here. They are
   * held apart from `pending` so nothing warns about them, and a coordinator
   * moves one out of here only by reconciling it explicitly.
   */
  const historical = new Map<number, PendingAttention>();
  /** Every thread event by seq, so a later note can mark it addressed in place. */
  const threadEvents = new Map<number, ThreadEvent>();
  /** Every decision by seq, active and retired alike; the two lists are views of it. */
  const decisions = new Map<number, ProjectDecision>();
  const retired = new Map<number, RetiredDecision>();
  let accountingFrom: number | null = null;

  /**
   * Take a decision out of the active set, naming the note that did it. Only
   * a decision this project actually made can be retired, and only once: a
   * second note aimed at the same seq changes nothing, so a retirement cannot
   * be rewritten by a later one that knows less.
   */
  const retire = (target: number, by: ProjectEventLike, reason: string): void => {
    const decision = decisions.get(target);
    if (!decision || retired.has(target)) return;
    retired.set(target, { ...decision, retiredBy: by.seq, retiredAt: by.timestamp, reason });
  };


  const discharge = (seq: number): void => {
    pending.delete(seq);
    historical.delete(seq);
    const event = threadEvents.get(seq);
    if (event) event.addressed = true;
  };

  for (const event of events) {
    if (event.type === PROJECT_NUDGED_EVENT) {
      state.nudges += 1;
      continue;
    }
    // `now` describes the turn that set it and nothing after. A compaction's
    // own `turn:end` falls mid-turn, so the user's message is not yet taken in.
    if (event.type === 'turn:end') {
      state.now = null;
      state.nowThread = null;
      if (!(event.data as { compact?: boolean } | null)?.compact) state.answeredBefore = null;
      continue;
    }
    if (event.type === USER_SENT_EVENT) {
      state.answeredBefore = event.timestamp;
      continue;
    }

    if (event.type === 'worker:started') {
      state.revision = event.seq;
      const data = event.data as { worker?: string; thread?: unknown } | null;
      if (data?.worker && typeof data.thread === 'number') {
        const thread = threads.get(data.thread);
        if (thread) {
          workerThread.set(data.worker, data.thread);
          if (!thread.workers.includes(data.worker)) thread.workers.push(data.worker);
        }
      }
      continue;
    }

    // New work for the worker: what it writes from here counts against the
    // thread the reassignment named, or none, not the thread it left.
    if (event.type === 'worker:reassigned') {
      state.revision = event.seq;
      const data = event.data as { worker?: string; thread?: unknown } | null;
      if (!data?.worker) continue;
      const thread = typeof data.thread === 'number' ? threads.get(data.thread) : undefined;
      if (thread) {
        workerThread.set(data.worker, thread.seq);
        if (!thread.workers.includes(data.worker)) thread.workers.push(data.worker);
      } else {
        workerThread.delete(data.worker);
      }
      continue;
    }

    if (event.type === 'worker:asked' || event.type === 'worker:reported') {
      state.revision = event.seq;
      const data = event.data as { worker?: string; text?: unknown; quietRepeat?: boolean } | null;
      // Never sent to the coordinator, so nothing is owed on it.
      if (!data?.worker || data.quietRepeat) continue;
      const kind = event.type === 'worker:asked' ? 'question' : 'report';
      const firstLine = firstLineOf(data.text);
      // A copy a move carried over with its thread names that thread; the
      // worker that wrote it may not have come along.
      const named = (event.data as { thread?: unknown }).thread;
      const threadSeq = typeof named === 'number' && threads.has(named) ? named : workerThread.get(data.worker) ?? null;
      const item: PendingAttention = {
        seq: event.seq, at: event.timestamp, kind, worker: data.worker, thread: threadSeq, firstLine, since: event.timestamp,
      };
      // Before the boundary nothing was recording dispositions, so an event
      // sitting here proves only that the flag did not exist yet.
      if (accountingFrom === null) historical.set(event.seq, item);
      else pending.set(event.seq, item);
      if (threadSeq !== null) {
        const thread = threads.get(threadSeq);
        if (thread) {
          const threadEvent: ThreadEvent = { seq: event.seq, at: event.timestamp, kind, worker: data.worker, addressed: false, firstLine };
          thread.events.push(threadEvent);
          threadEvents.set(event.seq, threadEvent);
        }
      }
      continue;
    }

    if (event.type === 'worker:moved') {
      state.revision = event.seq;
      // What it wrote here and nobody had accounted for went with it, copied
      // into the project it moved to, which owes the disposition now.
      const worker = (event.data as { worker?: string } | null)?.worker;
      if (!worker) continue;
      for (const item of [...pending.values()]) if (item.worker === worker) discharge(item.seq);
      workerThread.delete(worker);
      continue;
    }

    if (event.type === 'worker:answered') {
      state.revision = event.seq;
      const answers = (event.data as { answers?: unknown } | null)?.answers;
      if (typeof answers === 'number') discharge(answers);
      continue;
    }

    if (event.type !== PROJECT_NOTED_EVENT) continue;
    const data = event.data as Partial<ProjectNotedData> | null;
    if (!data || typeof data.text !== 'string') continue;
    state.revision = event.seq;
    switch (data.kind) {
      case 'outcome':
        state.outcome = data.text;
        break;
      case 'story':
        state.story = { seq: event.seq, at: event.timestamp, text: data.text, closedSince: 0, changedSince: 0 };
        break;
      case 'decision':
        decisions.set(event.seq, { seq: event.seq, at: event.timestamp, text: data.text, by: data.by === 'user' ? 'user' : 'coordinator' });
        // A correction states what it replaces. Everything it names leaves
        // the active set now, so the two never bind at once.
        if (Array.isArray(data.supersedes)) {
          for (const target of data.supersedes) if (typeof target === 'number') retire(target, event, data.text);
        }
        break;
      case 'retire':
        // A decision withdrawn with nothing put in its place.
        if (Array.isArray(data.supersedes)) {
          for (const target of data.supersedes) if (typeof target === 'number') retire(target, event, data.text);
        }
        break;
      case 'priority':
        state.priority = {
          seq: event.seq,
          at: event.timestamp,
          text: data.text,
          thread: typeof data.ref === 'number' ? data.ref : null,
        };
        break;
      case 'open': {
        const thread: ProjectOpenThread = {
          seq: event.seq,
          at: event.timestamp,
          text: data.text,
          summary: null,
          evidence: [],
          label: null,
          name: null,
          owner: null,
          nextAction: null,
          waitingOn: null,
          workers: [],
          events: [],
          updatedAt: event.timestamp,
          waitingSince: event.timestamp,
        };

        applyThreadFields(thread, data, event.timestamp);
        // An `open` that says nothing about readiness has not been
        // reconciled; only an owner makes `waitingOn: null` mean ready.
        if (!('waitingOn' in data)) thread.waitingOn = null;
        threads.set(event.seq, thread);
        for (const worker of thread.workers) workerThread.set(worker, event.seq);
        if (state.story) state.story.changedSince += 1;
        break;
      }
      case 'update': {
        if (typeof data.ref !== 'number') break;
        const thread = threads.get(data.ref);
        if (!thread || thread.closedAt !== undefined) break;
        // Asking again is how a coordinator puts an ask that decayed back in front of the user.
        if (applyThreadFields(thread, data, event.timestamp) && thread.parked?.decayed) delete thread.parked;
        // An update's text is where the work has got to. It used to be
        // discarded, so the only durable account of a thread was its next
        // action and whatever a reader could infer from that.
        if (data.text.trim()) thread.summary = data.text.trim();
        thread.updatedAt = event.timestamp;

        // Naming a worker on an update attaches it here, the same as `open`
        // does. Attaching only the ones the thread had never listed would
        // leave a worker that went to another thread and came back writing
        // its reports against the thread it left.
        if (Array.isArray(data.workers)) {
          for (const worker of data.workers) {
            if (typeof worker === 'string' && worker) workerThread.set(worker, thread.seq);
          }
        }
        if (Array.isArray(data.addresses)) {
          for (const seq of data.addresses) if (typeof seq === 'number') discharge(seq);
        }
        break;
      }
      case 'close': {
        if (typeof data.ref !== 'number') break;
        const thread = threads.get(data.ref);
        if (!thread || thread.closedAt !== undefined) break;
        thread.closedAt = event.timestamp;
        thread.updatedAt = event.timestamp;
        if (data.text) thread.resolution = data.text;
        if (Array.isArray(data.addresses)) {
          for (const seq of data.addresses) if (typeof seq === 'number') discharge(seq);
        }
        // Closing a thread accounts for the events written on it up to this
        // point. Events the same worker wrote on another thread are not
        // this thread's to close, so they stay pending.
        for (const threadEvent of thread.events) {
          if (threadEvent.seq <= event.seq) discharge(threadEvent.seq);
        }
        // The workers are no longer carrying it; what they write next is
        // attributed to whatever thread they are attached to then.
        for (const worker of thread.workers) {
          if (workerThread.get(worker) === thread.seq) workerThread.delete(worker);
        }
        // A priority names the work to get on with; the work is over.
        if (state.priority?.thread === thread.seq) state.priority = null;
        closedOrder.push(thread.seq);
        if (state.story) state.story.closedSince += 1;
        break;
      }

      case 'park':
      case 'unpark': {
        if (typeof data.ref !== 'number') break;
        const thread = threads.get(data.ref);
        if (!thread || thread.closedAt !== undefined) break;
        thread.updatedAt = event.timestamp;
        if (state.story) state.story.changedSince += 1;
        if (data.kind === 'unpark') {
          // Back as a fresh wait: an ask restored from the backlog gets its full time again.
          if (thread.parked) thread.waitingSince = event.timestamp;
          delete thread.parked;
          break;
        }
        thread.parked = {
          at: event.timestamp,
          reason: data.text,
          by: data.by === 'user' ? 'user' : 'coordinator',
          ...(data.decayed ? { decayed: true as const } : {}),
        };
        // Parked work is not the work the project is on.
        if (state.priority?.thread === thread.seq) state.priority = null;
        break;
      }

      case 'rank':
        // The whole order, each time: the user restates priorities as a list,
        // and a partial reorder would leave the rest in an order nobody chose.
        if (Array.isArray(data.order)) state.rank = data.order.filter((seq): seq is number => typeof seq === 'number');
        break;

      case 'accounting':
        // One boundary per coordinator: the first one is the record, and a
        // second note cannot move it and quietly unaccount what came after.
        if (accountingFrom === null) accountingFrom = event.seq;
        break;
      case 'reconcile': {
        // Only a pre-boundary event, and only one the coordinator named by
        // seq. There is no blanket clear and nothing is read out of prose.
        if (!Array.isArray(data.addresses)) break;
        for (const seq of data.addresses) {
          if (typeof seq !== 'number') continue;
          const item = historical.get(seq);
          if (!item) continue;
          historical.delete(seq);
          if (data.disposition === 'open') {
            // Still real work, and it starts waiting now rather than
            // backdated to a report nobody was accounting for.
            pending.set(seq, { ...item, since: event.timestamp, reconciledAt: event.timestamp });
          } else {
            const threadEvent = threadEvents.get(seq);
            if (threadEvent) threadEvent.addressed = true;
          }
        }
        break;
      }
      case 'now': {
        state.now = data.text;
        const bound = typeof data.ref === 'number' ? threads.get(data.ref) : undefined;
        state.nowThread = bound && bound.closedAt === undefined && !bound.parked && bound.waitingOn === null ? bound.seq : null;
        break;
      }
      default:
        break;
    }
    // The turn's thread stops being worked the moment it closes, is parked or waits on something.
    if (state.nowThread !== null) {
      const bound = threads.get(state.nowThread);
      if (!bound || bound.closedAt !== undefined || bound.parked || bound.waitingOn !== null) state.nowThread = null;
    }
  }

  for (const thread of threads.values()) {
    if (thread.closedAt === undefined) state.open.push(thread);
  }
  // A closed thread has left the list the order ranks.
  state.rank = state.rank.filter((seq) => threads.get(seq)?.closedAt === undefined);
  state.closed = closedOrder.map((seq) => threads.get(seq)).filter((thread): thread is ProjectOpenThread => Boolean(thread));
  state.attention = [...pending.values()].sort((a, b) => a.seq - b.seq);
  state.historical = [...historical.values()].sort((a, b) => a.seq - b.seq);
  state.decisions = [...decisions.values()].filter((decision) => !retired.has(decision.seq));
  state.retired = [...retired.values()].sort((a, b) => a.seq - b.seq);
  state.accountingFrom = accountingFrom;
  return state;
}


/**
 * Whether the turn that just ended left the record behind. Two ways it can:
 * it dispatched or answered a worker and wrote no note at all, or it ended
 * with a worker's report or question — one that was already waiting when the
 * turn began — still unaccounted for. Reading a message from the user does
 * not count on its own: a question answered in conversation need not be a
 * decision.
 *
 * The second case is the one the old check missed. A coordinator that read a
 * report, wrote `--now "reading the report"` and moved on satisfied it
 * (proved by probe, 2026-09-20), which is how a worker's finding could be
 * delivered, acknowledged and dropped.
 */
export function turnLeftStateStale(events: readonly ProjectEventLike[]): boolean {
  return unaddressedAfterTurn(events).stale;
}

export interface TurnStaleness {
  stale: boolean;
  /** Worker events that were waiting before the turn began and still are. */
  pending: PendingAttention[];
  /** The turn changed the roster and wrote no note at all. */
  unnoted: boolean;
}

export function unaddressedAfterTurn(events: readonly ProjectEventLike[]): TurnStaleness {
  let lastInput = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'input:sent') { lastInput = i; break; }
  }
  const inputSeq = lastInput >= 0 ? events[lastInput].seq : Infinity;
  return turnStaleness(events.slice(lastInput + 1), inputSeq, foldProjectState(events).attention);
}

/** The event types after the last input that `turnStaleness` looks at. */
export const TURN_STALENESS_EVENT_TYPES = ['worker:started', 'worker:answered', PROJECT_NOTED_EVENT] as const;

/**
 * `unaddressedAfterTurn` from its parts, so a caller with a long log can read
 * only the turn's events and the project state it already has.
 */
export function turnStaleness(
  turn: readonly ProjectEventLike[],
  inputSeq: number,
  attention: readonly PendingAttention[],
): TurnStaleness {
  // A worker moved in from another project was not this turn's doing.
  const changed = turn.some((event) => (event.type === 'worker:started' && !(event.data as { movedFrom?: unknown } | null)?.movedFrom)
    || event.type === 'worker:answered');
  const noted = turn.some((event) => event.type === PROJECT_NOTED_EVENT);
  const unnoted = changed && !noted;

  // Only what was already waiting when the turn started: a report that
  // arrived mid-turn has not had a turn to be handled in yet.
  const pending = attention.filter((item) => item.seq < inputSeq);
  return { stale: unnoted || pending.length > 0, pending, unnoted };
}

function renderOwner(owner: ThreadOwner, user: string): string {
  switch (owner.kind) {
    case 'coordinator': return 'you';
    case 'user': return user;
    case 'worker': return owner.worker;
    case 'external': return owner.who;
  }
}

function renderWait(wait: ThreadWait): string {
  const target = wait.worker ?? (wait.thread !== undefined ? `thread [${wait.thread}]` : null);
  return `waiting on ${wait.kind}${target ? ` ${target}` : ''}: ${wait.text}`;
}

/** When anything last moved a thread: a note on it, or a report or question from a worker on it. */
export function threadLastTouched(thread: ProjectOpenThread): number {
  const events = thread.events ?? [];
  return Math.max(thread.updatedAt, events.length > 0 ? events[events.length - 1].at : 0);
}

/** "40m", "5h", "3d": how long ago, short enough for a detail line. */
export function formatAgo(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export interface StaleProjectItems {
  /** Open, unparked threads nothing has touched for `STALE_AFTER_MS`, oldest first. */
  threads: Array<{ thread: ProjectOpenThread; idleMs: number }>;
  /** Why the priority needs looking at, or null when it does not (or there is none). */
  priority: { text: string; reason: 'unbound' | 'stale' } | null;
}

/**
 * What the coordinator is shown again each turn until it closes, parks or
 * touches it. A thread is stale when neither a note nor a worker event has
 * moved it for a day. The priority is stale when its thread is, and is always
 * flagged when it names no thread, because only a bound priority clears when
 * its work closes.
 */
export function staleProjectItems(state: ProjectState, now: number, staleAfterMs = STALE_AFTER_MS): StaleProjectItems {
  const threads = (state.open ?? [])
    .filter((thread) => !thread.parked)
    .map((thread) => ({ thread, idleMs: now - threadLastTouched(thread) }))
    .filter((entry) => entry.idleMs >= staleAfterMs)
    .sort((a, b) => b.idleMs - a.idleMs);
  let priority: StaleProjectItems['priority'] = null;
  if (state.priority) {
    if (state.priority.thread === null) priority = { text: state.priority.text, reason: 'unbound' };
    else if (threads.some((entry) => entry.thread.seq === state.priority!.thread)) priority = { text: state.priority.text, reason: 'stale' };
  }
  return { threads, priority };
}

function renderThread(thread: ProjectOpenThread, user: string, now?: number): string[] {
  const lines = [`- [${thread.seq}] ${thread.text}`];
  // Where it has got to comes before what happens next: a reader deciding
  // anything about this thread needs the established fact first.
  if (thread.summary) lines.push(`  so far: ${thread.summary}`);
  // `?? []` for the same reason `events` has it below: for the length of an
  // activation the CLI is newer than the server it is talking to, and the
  // running one answers with a shape that predates these fields.
  const evidence = thread.evidence ?? [];
  if (evidence.length > 0) lines.push(`  evidence: ${evidence.join('; ')}`);

  if (thread.name) lines.push(`  name: ${thread.name}`);
  if (thread.label) lines.push(`  label: ${thread.label}`);
  const detail: string[] = [];
  detail.push(thread.owner ? `owner ${renderOwner(thread.owner, user)}` : 'no owner noted');
  if (thread.nextAction) detail.push(`next: ${thread.nextAction}`);
  else if (thread.owner) detail.push('no next action noted');
  detail.push(thread.waitingOn ? renderWait(thread.waitingOn) : 'ready');
  if (now !== undefined) detail.push(`touched ${formatAgo(now - threadLastTouched(thread))} ago`);
  lines.push(`  ${detail.join(' · ')}`);

  // A CLI is newer than the server it is talking to for the length of an
  // activation: the running server may still be answering with a shape that
  // predates threads, where an entry has no events at all. Rendering what it
  // did send beats dying on what it did not — front hit this on a `note
  // --now`, where the crash came after the write and made a mutation that had
  // landed look like it had failed (2026-09-20).
  const unaddressed = (thread.events ?? []).filter((event) => !event.addressed);
  for (const event of unaddressed) {
    lines.push(`  [${event.seq}] ${event.kind} from ${event.worker}, not yet accounted for: ${event.firstLine}`);
  }
  return lines;
}

export interface RenderProjectStateOptions {
  /**
   * Also print what is no longer active: the decisions that were replaced or
   * retired, the closed threads, and the reports from before accounting
   * started. Off by default, which is what makes this projection small enough
   * to put in front of every turn.
   */
  history?: boolean;
  /** The CLI to name in the pointers to history; omitted, they are left out. */
  cli?: string;
  /** The conversation the history commands would be run against. */
  conversationId?: string;
  /** What to call the user in the text; defaults to "the user". */
  userName?: string;
  /** The clock to age threads and the priority against; omitted, no ages are shown. */
  now?: number;
  /**
   * The revision of the record the reader was last shown. Given, the decisions
   * in force are not listed again: only the ones made or taken out of force
   * since, with the count and where the full list is. Everything else prints
   * in full. Decisions are where a long project's record grows (138 in force,
   * 37,000 characters, in one project in Nov 2026), and they change rarely.
   */
  decisionsSince?: number;
}

function renderDecisionChanges(state: ProjectState, since: number, user: string, options: RenderProjectStateOptions): string[] {
  const whose = (decision: ProjectDecision): string => (decision.by === 'user' ? ` (${user}'s call)` : '');
  const added = state.decisions.filter((decision) => decision.seq > since);
  const withdrawn = (state.retired ?? []).filter((decision) => decision.retiredBy > since && decision.seq <= since);
  const where = options.cli && options.conversationId
    ? `\`${options.cli} session state ${options.conversationId}\` lists them all`
    : '`session state <conv>` lists them all';
  const count = `${state.decisions.length} in force`;
  if (added.length === 0 && withdrawn.length === 0) {
    return [`Decisions: ${count}, none made or withdrawn since you last saw the record (${where}).`];
  }
  const lines = [`Decisions: ${count}, the rest as you last saw them (${where}). Since then:`];
  for (const decision of added) lines.push(`- new [${decision.seq}] ${decision.text}${whose(decision)}`);
  for (const decision of withdrawn) lines.push(`- no longer in force [${decision.seq}] ${decision.text} — [${decision.retiredBy}] ${decision.reason}`);
  return lines;
}

/**
 * The written state as text. By default this is the *active* projection —
 * what is currently true and currently binding — and it is the same text
 * everywhere: `session state`, the restore block after a compaction, and the
 * orientation put in front of an ordinary or report-driven turn.
 *
 * What it leaves out is as deliberate as what it keeps. A project that has
 * run for a while accumulates a decision and its correction, threads it has
 * finished, and reports written before anything recorded a disposition:
 * front's own record folded to 58 decisions and 49 such reports, 24KB of
 * text, most of it no longer instructions. Those stay retrievable — nothing
 * is deleted and their provenance survives — and `history: true` prints them.
 */
export function renderProjectState(state: ProjectState, options: RenderProjectStateOptions = {}): string {
  const user = options.userName ?? 'the user';
  const lines: string[] = [];
  const retired = state.retired ?? [];
  const closed = state.closed ?? [];
  const historical = state.historical ?? [];
  lines.push(`Outcome: ${state.outcome ?? '(not noted yet)'}`);
  if (state.story) {
    const age = options.now !== undefined ? `written ${formatAgo(options.now - state.story.at)} ago` : 'as last written';
    const since = state.story.closedSince + state.story.changedSince;
    lines.push(`Where it stands (${age}${since > 0 ? `; ${since} thread change${since === 1 ? '' : 's'} since` : ''}): ${state.story.text}`);
  }
  if (state.priority) {
    const where = state.priority.thread !== null ? ` (thread [${state.priority.thread}])` : '';
    const age = options.now !== undefined ? ` · set ${formatAgo(options.now - state.priority.at)} ago` : '';
    lines.push(`Priority: ${state.priority.text}${where}${age}`);
  }
  if ((state.rank ?? []).length > 0) lines.push(`Rank (${user}'s order): ${state.rank.map((seq) => `[${seq}]`).join(' ')}`);
  if (options.decisionsSince !== undefined) {
    lines.push(...renderDecisionChanges(state, options.decisionsSince, user, options));
  } else if ((state.decisions ?? []).length > 0) {
    lines.push('Decisions in force:');
    for (const decision of state.decisions) {
      lines.push(`- [${decision.seq}] ${decision.text}${decision.by === 'user' ? ` (${user}'s call)` : ''}`);
    }
  } else {
    lines.push('Decisions in force: none noted.');
  }
  const active = (state.open ?? []).filter((thread) => !thread.parked);
  const parked = (state.open ?? []).filter((thread) => thread.parked);
  if (active.length > 0) {
    lines.push('Open threads:');
    for (const thread of active) lines.push(...renderThread(thread, user, options.now));
  } else {
    lines.push('Open threads: none.');
  }
  // One line each: kept, not being worked, and not asking for anything.
  if (parked.length > 0) {
    lines.push('Parked (`--unpark <id>` brings one back):');
    for (const thread of parked) {
      const whose = thread.parked!.by === 'user' ? ` (${user}'s call: do not resurface it)`
        : thread.parked!.decayed ? ' (only if the work is blocked on it: unpark it, which brings back the question asked on it; ask again if there is none)' : '';
      lines.push(`- [${thread.seq}] ${thread.text} — ${thread.parked!.reason}${whose}`);
    }
  }
  if ((state.attention ?? []).length > 0) {
    lines.push(`Waiting on your disposition (${state.attention.length}):`);
    for (const item of state.attention) {
      const where = item.thread === null ? 'no thread' : `thread [${item.thread}]`;
      const reopened = item.reconciledAt !== undefined ? ', reopened when you reconciled it' : '';
      lines.push(`- [${item.seq}] ${item.kind} from ${item.worker} (${where}${reopened}): ${item.firstLine}`);
    }
  }
  if (state.now) lines.push(`Now: ${state.now}`);

  if (!options.history) {
    const counts: string[] = [];
    if (retired.length > 0) counts.push(`${retired.length} decision${retired.length === 1 ? '' : 's'} no longer in force`);
    if (closed.length > 0) counts.push(`${closed.length} closed thread${closed.length === 1 ? '' : 's'}`);
    if (historical.length > 0) counts.push(`${historical.length} report${historical.length === 1 ? '' : 's'} from before accounting started`);
    if (counts.length > 0) {
      const how = options.cli && options.conversationId
        ? ` — \`${options.cli} session state ${options.conversationId} --history\``
        : ' — `session state <conv> --history`';
      lines.push(`History, kept and not shown here: ${counts.join(', ')}${how}`);
    }
    return lines.join('\n');
  }

  if (retired.length > 0) {
    lines.push('Decisions no longer in force (kept; what replaced or withdrew each is in brackets):');
    for (const decision of retired) {
      lines.push(`- [${decision.seq}] ${decision.text}${decision.by === 'user' ? ` (${user}'s call)` : ''}`);
      lines.push(`  [${decision.retiredBy}] ${decision.reason}`);
    }
  }
  if (closed.length > 0) {
    lines.push('Closed threads:');
    for (const thread of closed) {
      lines.push(`- [${thread.seq}] ${thread.text}${thread.resolution ? ` — ${thread.resolution}` : ''}`);
    }
  }
  if (historical.length > 0) {
    lines.push(
      `From before this project started accounting for worker results (${historical.length}), disposition unknown —`,
      'these are not overdue, and nothing will remind you about them. Say what happened to one with',
      '`note --reconcile <seq> --as handled|superseded|open --with "<what actually happened>"`:',
    );
    for (const item of historical) {
      lines.push(`- [${item.seq}] ${item.kind} from ${item.worker}: ${item.firstLine}`);
    }
  }
  return lines.join('\n');
}

/**
 * What a thread waits on, in words the panel can show. A dependency on
 * another thread is recorded by its id (`--waiting-on dependency:8112`), so it
 * reads as that thread's name; any other wait that is only a thread id reads
 * the same way, and one naming no thread this project has reads "another
 * thread" (2026-10-17, thread 41740: four CK3 workers read "Waiting on 8112").
 */
export function waitWords(wait: ThreadWait, threads: readonly ProjectOpenThread[]): string {
  const ref = waitedThread(wait);
  if (ref !== null) {
    const thread = threads.find((candidate) => candidate.seq === ref);
    return thread ? withoutThreadRefs(thread.name ?? thread.label ?? thread.text) : 'another thread';
  }
  return withoutThreadRefs(wait.text) || 'another thread';
}

/** The thread a wait names: a dependency's thread, or a wait that is only a thread id ("8112", "[8112]"). */
export function waitedThread(wait: ThreadWait): number | null {
  if (wait.thread !== undefined) return wait.thread;
  const bare = /^(?:thread\s*)?[#[]?(\d+)\]?$/i.exec(wait.text.trim());
  return bare ? Number(bare[1]) : null;
}

/**
 * Thread references such as "(thread [948])" or "[15324]" are ids the
 * coordinator writes for itself; the sidebar shows the words only.
 */
export function withoutThreadRefs(text: string): string {
  return text
    .replace(/\s*\((?:threads?\s*)?\[\d+\](?:\s*(?:,|and)\s*\[\d+\])*\)/gi, '')
    .replace(/\s*\[\d+\]/g, '')
    .trim();
}
