/**
 * A project as every view of it gets it: what is there, what can be done, and
 * where things open. `ConversationView` makes one for the conversation that is
 * open and hands the same one to whichever view is on show (`views/registry.ts`),
 * so nothing here says what anything looks like.
 *
 * Who owns what:
 * - The conversation page owns loading, sending, the reply box with its drafts,
 *   files and notes, permission requests, the transcript, what has been read,
 *   and the header and side panel. They stay put when the view changes.
 * - A view owns how the project is laid out and handled in the space over the
 *   transcript, and may change how the reply box behaves while it is on show
 *   (`useReplyBox`). What it has open is its own, and goes with it.
 *
 * An ordinary session and a worker's conversation have one too, with
 * `isProject` false and nobody working for it.
 */
import type { RefObject } from 'react';
import type { DisconnectCause } from '@liggi/agent-ui-harness/client';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import type { JobProgress } from '@/services/sessions/job-progress';
import type { Character, PersonBrief } from '@/types/character';
import type { ShownDecision, ShownOpenDecision } from '@/types/decisions';
import type { ProjectState } from '@/types/project-state';
import type { SessionReference, WorkerCardState } from '@/types/worker-events';
import type { Place } from '@/utils/project-places';
import type { ComposerRef } from '../components/Composer';
import type { JumpResult, MessageTarget } from '../components/ConversationView/message-jump';
import type { PendingInput, RenderItem } from '../hooks/useHarnessSession';
import type { UnifiedConversationSummary } from '../types';
import type { ReplyBoxUse } from './reply-box';

export interface ProjectModel {
  /** The conversation: a project's is its coordinator's. */
  id: string;
  title: string | null;
  /** What to call the agent it is with: Coordinator, or Claude, Codex or Gemini. */
  agent: string;
  /** The same by its make, whatever its part here. */
  provider: string;
  isProject: boolean;
  /** The project it works for, when it is a worker's. */
  parent: string | null;
  /** Imported: it can be read and not written to. */
  readOnly: boolean;

  /** False until the conversation's recent events are in. Nothing should be drawn as news before that. */
  ready: boolean;
  /** Everything there was on opening it is in too. */
  settled: boolean;
  /** The user has just started it by answering the question on the first screen, and is still in the middle of that. */
  begun: boolean;
  /** Whether the server has said who works here. Until then `workers` may be how they were when this was last open. */
  known: boolean;
  /** Set while the page can't hear the server. */
  lost: DisconnectCause | null;
  connected: boolean;
  /** The agent is in a turn. */
  running: boolean;
  /** What it left running between turns, in words. */
  waitingFor: string | null;
  /** Why the last thing that was tried failed. */
  error: string | null;

  /** The newest part of the conversation's log, and the same as the transcript draws it. For all of it, back to any point, `useProjectHistory`. */
  events: readonly SessionEvent[];
  items: readonly RenderItem[];
  /** Sent and not read by the agent yet. */
  unsent: readonly PendingInput[];
  /** The time of the newest thing there is to read. */
  newest: number;

  /** Everyone it has sent out, those put away too. `worker` is a worker's own conversation, and `thread` the open thread it is on. */
  workers: readonly WorkerCardState[];
  /** The coordinator's own record: the outcome, the threads, the decisions that bind. */
  record: ProjectState | null;
  /** What is running or has just ended, here and with its workers. `session` is whose it is. */
  jobs: readonly JobProgress[];
  /** The questions still waiting on the user, oldest first. `asked.thread` is the thread each is about. */
  questions: readonly ShownOpenDecision[];
  /** Those and the ones answered or closed since. */
  decisions: readonly ShownDecision[];
  /** A question the agent's own tool is waiting on, answered in the transcript. */
  toolQuestion: { id: string; question: string } | null;

  /** Who the conversation is with, and everyone here by conversation. Undefined from a server that knows nobody. */
  character: Character | null | undefined;
  people: Readonly<Record<string, PersonBrief>> | undefined;
  /** Where the server has put it on the maps of the views that have one. Undefined until it has said. */
  place: Place | null | undefined;
  /** Its row in the sidebar, if it has one. */
  listed: UnifiedConversationSummary | null;
  /** What to call the sessions named in what workers say they wait on. */
  references: Readonly<Record<string, SessionReference>> | undefined;

  /** The side panel, when there is one. */
  panel: { open: boolean; toggle: () => void } | null;
  actions: ProjectActions;
  go: ProjectNavigation;
  replyBox: ReplyBoxAccess;
}

/** The same functions for as long as the conversation is open. Each does the same thing in every view. */
export interface ProjectActions {
  /**
   * Sends the agent a message apart from the reply box, whose draft, files and
   * notes stay for the next one. `answers` is the id of the message it is in
   * answer to. Resolves to whether Lattice took it; `error` says why not.
   */
  send: (text: string, options?: { answers?: string }) => Promise<boolean>;
  /** Answers a question with one of its options or in the user's own words. Throws if it couldn't be. The shared card, `DecisionAskCard`, does this itself. */
  answerQuestion: (question: string, answer: string) => Promise<void>;
  dismissQuestion: (question: string) => Promise<void>;
  /** Makes a session a project. Gives why it couldn't, or null. */
  makeProject: () => Promise<string | null>;
}

/** Where everything opens. A view may open something in place instead, but each of these ends up in the same spot whichever view it is called from. */
export interface ProjectNavigation {
  /** The transcript, over the view, until the user goes back to it. */
  transcript: () => void;
  /** The transcript at one message, however far back. */
  message: (target: MessageTarget) => Promise<JumpResult>;
  /** The transcript at a question's card. */
  question: (question: string) => Promise<JumpResult>;
  /** A worker's own conversation, in the view it opens with, or on its transcript. Back returns here. */
  worker: (worker: string, open?: 'transcript') => void;
  /** A job's page in Jobs, by `encodeLocalJobId(job.session, job.label)`. Back returns here. */
  job: (id: string) => void;
  /** Loads the conversation back to an event, without going anywhere. */
  loadBackTo: (seq: number) => Promise<void>;
}

export interface ReplyBoxAccess {
  /** For `useReplyBox`, which is how a view uses this. */
  use: (use: ReplyBoxUse | null) => void;
  /** Over the reply box and inside its outline, for a view to portal into. */
  above: HTMLElement | null;
  editor: RefObject<ComposerRef | null>;
}
