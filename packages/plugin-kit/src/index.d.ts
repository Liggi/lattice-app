/**
 * The contract between Lattice and a plugin.
 *
 * A plugin is a package installed under `<config dir>/plugins/node_modules`
 * and named in `config.json`'s `plugins`. Its package.json has a `lattice`
 * field (`LatticePluginManifest`). Lattice imports the server entry at startup
 * and calls its default export with a `LatticePluginHost`; the web app imports
 * the web entry at runtime and calls its default export with a
 * `LatticeWebHost`.
 *
 * A plugin runs with all of Lattice's access: install only what you trust.
 */

import type { Router } from 'express';
import type { ComponentType } from 'react';

export interface LatticePluginManifest {
  /** Lowercase letters, digits and dashes; names its routes, page paths and data folder. */
  id: string;
  /** The contract version the plugin was built for: 1. Lattice refuses any other. */
  api: number;
  /** Server entry, an ES module, relative to the package. */
  server?: string;
  /** Web entry, a single bundled ES module, relative to the package. */
  web?: string;
  /** Stylesheet the web app loads with the web entry. */
  css?: string;
}

export interface LatticePluginLog {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/** What an agent sent with `lattice plugin <id> <command>`. */
export interface LatticePluginCommandInput {
  /** The conversation the agent named with --session. */
  session: string;
  /** Every other `--name value` flag, by name. */
  args: Record<string, string>;
  /** Standard input, verbatim; empty when nothing was piped. */
  text: string;
}

/** A skill Lattice gives the agents in its sessions, so they know when and how to use a plugin's commands. */
export interface LatticePluginSkill {
  /** Lowercase letters, digits and dashes; agents see it as `lattice:<name>` in Claude, `lattice-<name>` in Codex. */
  name: string;
  /** When an agent should use it, as a skill's description says it. */
  description: string;
  /** The instructions, in markdown. Name commands as `${host.cli} plugin <id> <name>`. */
  body: string;
}

export interface LatticeConfirmOption {
  label: string;
  /** What choosing it sets in motion, in one line. */
  consequence: string;
  recommended?: boolean;
}

export interface LatticeConfirmCard {
  /** One line: the ask. */
  question: string;
  /** Shown in full and exactly as given, line breaks kept, on the open and the answered card. */
  detail?: string;
  options: LatticeConfirmOption[];
  /** The label of the option whose choice runs the action. */
  runs: string;
  /**
   * A card view the plugin's web entry registers (`web.cardView`), drawn in
   * place of `detail` on the open and the answered card. `detail` is still
   * what the agent and the panel read.
   */
  view?: string;
}

/** What a confirm handler is told besides the payload. */
export interface LatticeConfirmContext {
  conversationId: string;
  cardId: string;
  /** Text the user edited in the card's view (`setEdit`) before choosing `runs`; absent when unedited. */
  edit?: string;
}

/** Keys the user saved with `lattice keys import` or in Settings that a plugin may read. */
export type LatticeKeyName = 'slack';

export type LatticeJobState =
  | 'starting'
  | 'working'
  | 'waiting'
  | 'stalled'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface LatticeJobRecord {
  id: string;
  provider: string;
  providerLabel: string;
  label: string;
  state: LatticeJobState;
  stateReason?: string | null;
  session?: string | null;
  project?: { id: string; name: string } | null;
  done: number;
  total: number | null;
  unit?: string;
  skipped?: number;
  failedCount?: number;
  stage?: string | null;
  stages?: Array<{ name: string; status: 'done' | 'active' | 'pending' }>;
  message?: string | null;
  /** Why the job is running, in one plain line (at most about 200 characters). */
  why?: string | null;
  startedAt: number;
  movedAt: number;
  updatedAt: number;
  endedAt?: number | null;
  ratePerMin?: number | null;
  etaAt?: number | null;
  etaGuess?: boolean;
  provenance?: string | null;
  command?: string | null;
  pid?: number | null;
  exitCode?: number | null;
  logTail?: string[];
  canStop?: boolean;
  externalUrl?: string | null;
  detailView?: { pluginId: string; view: string; payload?: unknown } | null;
}

export interface LatticeJobProviderSnapshot {
  jobs: LatticeJobRecord[];
  warning?: string | null;
}

export interface LatticeJobProvider {
  /** Short stable id, e.g. `'ci-runner'`. */
  id: string;
  /** Plain-English name shown in Running now (`CI runner`). */
  label: string;
  list(): Promise<LatticeJobProviderSnapshot>;
  stop?(jobId: string): Promise<void>;
  /** Optional push subscription: call `onChange` whenever this provider's jobs change; returns unsubscribe. */
  subscribe?(onChange: () => void): () => void;
}

export interface LatticeJobDetailViewProps {
  job: LatticeJobRecord;
  payload: unknown;
}

export interface LatticeInboxOption {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
  /**
   * The question this option answers, when one item asks several. Options
   * sharing a `question` (in order of first appearance) are shown together;
   * the user picks one per question, recommended ones picked to start, and
   * sends them at once: `act` gets their ids joined with `,`.
   */
  question?: string;
}

export interface LatticeInboxItem {
  /** Stable id within this plugin (e.g. `due:cmt-123` or `weekly:2026-W50`). */
  id: string;
  /** Group or source label shown on the row (e.g. `Reminders · Weekly`). */
  source: string;
  /** Short kind label shown on the row (e.g. `Overdue`, `Due soon`, `Weekly check-in`). */
  kindLabel: string;
  title: string;
  reason: string;
  context?: string[];
  priority: boolean;
  /** Optional severity hint: `urgent` renders in red (e.g. overdue), `warning` in amber, `info` neutral. */
  severity?: 'urgent' | 'warning' | 'info';
  priorityReason?: string | null;
  since: number;
  /** App path opened by the header's Open button (e.g. `/p/reminders`). */
  href?: string;
  options: LatticeInboxOption[];
  /**
   * An outside source the item comes from. In Work, items with a section are
   * listed under its own heading below the user's projects; without one, the
   * item sits with the user's projects.
   */
  section?: LatticeInboxSection;
  /**
   * What the user has to supply, drawn as a tile like a session's question's;
   * `reply` is a message waiting for the user's answer. The row's word is
   * `kindLabel`.
   */
  requestKind?: 'go-ahead' | 'decision' | 'review' | 'access' | 'info' | 'reply';
  /** The list row's title when `title` (the full question, shown in the detail) is long. */
  shortTitle?: string;
  /** What the item is about, under the section's name in the detail (e.g. a task's name). */
  subtitle?: string;
  /** What happens if the user never answers. */
  ifUnanswered?: string | null;
  /** An http(s) page for the item outside Lattice, opened in a new tab from the detail's top line. */
  externalUrl?: string;
  /** The link's words; defaults to `Open`. */
  externalLabel?: string;
  /** An http(s) pull request the item is about, linked on the detail's second line. */
  pr?: { label: string; url: string };
  /**
   * Shows a reply box; its text reaches `act` as `note` with `optionId`
   * `reply`. A failure the provider throws is shown on the card.
   */
  allowReply?: boolean;
  replyPlaceholder?: string;
  /** False hides the card's Dismiss, for a source Lattice cannot dismiss in. Defaults to true. */
  dismissible?: boolean;
  /**
   * Screenshots shown on the card, opening Lattice's full-screen viewer. Each
   * `url` is a Lattice path under `/api/plugins/` (the plugin's own router)
   * or `/api/images`; other URLs are dropped, and only the first 8 are kept.
   */
  images?: Array<{ url: string; caption?: string }>;
  /**
   * Earlier turns on the same outside thread, oldest first, shown above the
   * card: the source's past questions in a line each and what the user sent.
   */
  thread?: LatticeInboxTurn[];
  /**
   * Set when nothing waits on the user because the source is working on what
   * they last sent. The item then lists as working, not waiting, until the
   * source asks again or the user hides it.
   */
  working?: { since: number; url?: string; label?: string };
}

/** One earlier turn on an outside thread. */
export interface LatticeInboxTurn {
  from: 'you' | 'source';
  at: number;
  text: string;
  /** Where the user sent it when that was not Lattice (e.g. `Runbox`, `Slack`). */
  via?: string;
}

/** A heading in Work for items from one outside source. */
export interface LatticeInboxSection {
  /** Stable, lowercase (e.g. `taskboard-queue`). */
  id: string;
  /** The heading (e.g. `Taskboard Queue`). */
  label: string;
  /** A mark drawn beside the heading and on the detail's top line. */
  icon?: 'fleet';
  /** The source's own logo, served from the plugin's router (`/api/plugins/<id>/...`); drawn in place of `icon`'s glyph. */
  iconUrl?: string;
  /** When Lattice last read the source, shown on the heading's refresh control. */
  syncedAt?: number;
}

export interface LatticeInboxProvider {
  list(now: number): LatticeInboxItem[] | Promise<LatticeInboxItem[]>;
  /** `optionId` is an option's id, the ids of the options picked on a card that asks several questions joined with `,`, or `reply` with the typed text as `note`. A thrown error's message is shown on the card. */
  act(itemId: string, optionId: string, note?: string): void | Promise<void>;
  dismiss?(itemId: string): void | Promise<void>;
  /** Reads the source again now, so the next `list` is current; run by the refresh mark on the section heading. */
  sync?(): void | Promise<void>;
}

export interface LatticePluginHost {
  readonly id: string;
  /** `<config dir>/plugin-data/<id>`, created before `activate` runs. */
  readonly dataDir: string;
  readonly log: LatticePluginLog;
  /** Mounted at `/api/plugins/<id>`, behind Lattice's sign-in. */
  readonly router: Router;
  /** Runs when the server stops: clear timers, abort requests. */
  onStop(fn: () => void | Promise<void>): void;
  /**
   * Answers `lattice plugin <id> <name> --session <conv> [--flag value…]`.
   * The returned text is printed to the agent; a thrown error's message is
   * printed as the failure.
   */
  command(name: string, handler: (input: LatticePluginCommandInput) => string | Promise<string>): void;
  /**
   * How an agent runs Lattice's CLI, for the instructions a plugin gives it:
   * `${host.cli} plugin <id> <name>`, or `${host.cli} session search …`.
   * Agents' shells do not have `lattice` on PATH.
   */
  readonly cli: string;
  /**
   * Gives every Claude and Codex session Lattice starts a skill, beside the
   * ones Lattice ships. Call it from `activate`: skills are written once the
   * server has loaded its plugins, and a session reads them when it starts.
   * Keep anything that changes while Lattice runs out of the body, and have
   * the agent ask a command for it instead.
   */
  skill(skill: LatticePluginSkill): void;
  sessions: {
    /**
     * Starts a new conversation whose first message is `message`, on the
     * user's default model, named `title` in the sidebar if one is given.
     *
     * For work the plugin itself kicks off. When the user clicks something to
     * start a session about an item, use `web.startSession` instead: the user
     * picks the model and writes their own first message, and the session is
     * told only what they clicked and how to read the item (see
     * `LatticeSessionOrigin`). Do not write a prompt that guesses what they want.
     */
    create(opts: { message: string; title?: string; workingDirectory?: string; provider?: 'claude' | 'codex' }): Promise<{ conversationId: string }>;
  };
  confirm: {
    /**
     * Puts a card in the conversation. Choosing `card.runs` calls the handler
     * registered for `action.name` with `action.payload`, once; the payload is
     * kept with the card, so an answer after a restart still runs it. A card
     * still unanswered in that conversation is replaced (`replaced`).
     */
    ask(conversationId: string, card: LatticeConfirmCard, action: { name: string; payload: unknown }): { cardId: string; replaced: boolean };
    /**
     * The handler's returned text is added to the line the agent reads with
     * the answer. A thrown error tells the agent it failed, and the action can
     * run again from a new card.
     */
    handle(name: string, fn: (payload: unknown, context: LatticeConfirmContext) => string | Promise<string>): void;
  };
  keys: {
    /** The saved key, read fresh on each call, or null when none is saved. Never log or print it. */
    get(name: LatticeKeyName): string | null;
  };
  /** Feed external long-running jobs into Lattice's core Running now view. */
  jobs?: {
    registerProvider(provider: LatticeJobProvider): void;
  };
  /** Contribute gentle, actionable cards into Lattice's cross-project Inbox. */
  inbox?: {
    registerProvider(provider: LatticeInboxProvider): void;
  };
  /**
   * Optional short text (kept concise) added to every new session's ambient
   * context. Return null or empty when nothing needs to be shown.
   */
  ambientPrompt?(fn: () => string | null): void;
}

export type LatticePluginActivate = (host: LatticePluginHost) => void | Promise<void>;

/** Lucide icons fit. */
export type LatticeIcon = ComponentType<{ size?: number | string; className?: string }>;

/** What a card view (`web.cardView`) is drawn with. */
export interface LatticeCardViewProps {
  cardId: string;
  conversationId: string;
  /** The payload the server put on the card with `confirm.ask`. */
  payload: unknown;
  /** The card still takes an answer. */
  open: boolean;
  /** The option the user chose, or null. */
  answer: string | null;
  /** The action has run, and cannot run again. */
  actionRan: boolean;
  /** While open: text sent to the action as `context.edit` when the user chooses `runs`; undefined sends none. */
  setEdit(edit: string | undefined): void;
  /** While open: stops `runs` being chosen, with why, shown on the option; null allows it again. */
  blockRuns(reason: string | null): void;
}

/**
 * What a session started from an item in a plugin is told about it. Say what
 * the user clicked and give the exact command or path that reads the item and
 * its evidence, and nothing more: the user may want to ask a question, change
 * the item or act on it, and their own message says which. No instructions,
 * no summary standing in for the item, no assumed task.
 */
export interface LatticeSessionOrigin {
  /** Where it started, as the user knows it: 'Feed', 'Reminders', 'Wiki'. Up to 40 characters. */
  source: string;
  /** The item's short title, e.g. a story's headline; shown above the composer. Up to 300 characters. */
  label: string;
  /**
   * The factual note added to the session's preamble: what the user clicked
   * and the exact `${host.cli} plugin <id> <command>` (or file path) that
   * prints the item with its evidence. Up to 4000 characters, with no line
   * that is only `---`.
   */
  context: string;
  /** App path back to the item, e.g. `/p/feed`; the label links to it. */
  href?: string;
  /** Sidebar title for the conversation, when the label would not make a good one. */
  title?: string;
}

/** Where a plugin's sidebar link sits: top rail, inside Inbox, collapsed under Tools or Experimental, or hidden. */
export type LatticeSidebarSection = 'top' | 'inbox' | 'tools' | 'experimental' | 'hidden';

export interface LatticeWebHost {
  readonly id: string;
  /** A page at `/p/<id><path>`; Lattice draws the sidebar and a header titled `title`. */
  page(path: string, component: ComponentType, opts: { title: string }): void;
  /** A link in the sidebar. `useBadge` is a hook, called on every render. */
  sidebarLink(link: { label: string; path: string; icon?: LatticeIcon; useBadge?: () => string | null; section?: LatticeSidebarSection }): void;
  /**
   * Draws the body of the plugin's confirm cards that name `name` as their
   * `view`, in the conversation, with the plugin's stylesheet applied.
   */
  cardView(name: string, component: ComponentType<LatticeCardViewProps>): void;
  /**
   * Draws an extra detail section inside Lattice's core Running now detail pane
   * for jobs whose `detailView` names this plugin and `name`.
   */
  jobDetailView?(name: string, component: ComponentType<LatticeJobDetailViewProps>): void;
  /** Requests to the plugin's own routes, `/api/plugins/<id><path>`; a non-2xx answer throws its `error`. */
  api: {
    get<T>(path: string): Promise<T>;
    post<T>(path: string, body?: unknown): Promise<T>;
  };
  /** Moves the app to a path: `/c/<conversationId>` for a session, `pagePath()` for the plugin's pages. */
  navigate(to: string): void;
  /** The app path of one of this plugin's pages. */
  pagePath(path?: string): string;
  /**
   * Opens the New screen with `origin` attached above an empty composer, for
   * when the user clicks something to start a session about an item ("Dig
   * in", "Discuss"). The user picks Project or Session and the model as for
   * any new session, and may type a message or send none; their words stay
   * the first message and `origin.context` goes in the preamble. Keep the
   * context to what was clicked and how to read the item: the plugin does not
   * know what the user wants to do with it.
   */
  startSession(origin: LatticeSessionOrigin): void;
}

export type LatticeWebActivate = (web: LatticeWebHost) => void;
