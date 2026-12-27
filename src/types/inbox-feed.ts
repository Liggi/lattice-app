/**
 * The cross-project Inbox (`GET /api/inbox`): everything across the user's
 * open sessions that is waiting on them or whose own run failed, in one list. The
 * server builds it (`services/sessions/inbox-feed.ts`); the Inbox page draws it.
 */

import type { DecisionRecord } from './decision-collection.js';
import type { ProjectContext, ProjectRef } from './project-context.js';

export type InboxItemKind = 'decision' | 'failed-run' | 'failing-pr' | 'plugin';
export type InboxGlyphKind = 'decision' | 'failed' | 'stalled' | 'waiting';
/** What the human has to supply on a `decision` card, one of five request kinds. */
export const INBOX_REQUEST_KINDS = ['go-ahead', 'decision', 'review', 'access', 'info'] as const;
export type InboxRequestKind = (typeof INBOX_REQUEST_KINDS)[number];
/** A plugin item may also be a message waiting for the user's reply; an agent's question cannot. */
export const INBOX_PLUGIN_REQUEST_KINDS = [...INBOX_REQUEST_KINDS, 'reply'] as const;
export type InboxItemRequestKind = (typeof INBOX_PLUGIN_REQUEST_KINDS)[number];

export interface InboxMetric {
  label: string;
  value: string;
  tone?: 'worse' | 'better' | 'neutral';
}

export interface InboxOption {
  label: string;
  description?: string;
  recommended?: boolean;
}

/** Inline content shown inside an Inbox item so the user can decide or review cold without opening chat. */
export interface InboxArtifact {
  kind: 'message' | 'text' | 'image' | 'table';
  /** Short plain label naming the artifact (e.g. "Draft", "Trade-offs", "Layout comparison"). */
  label: string;
  /** Quiet metadata line (e.g. "Slack DM to Sam Patel", "2 screenshots"). */
  meta?: string;
  /** Verbatim text for `message` or `text` artifacts. */
  body?: string;
  /** Whether the user can edit `body` inline before approving (e.g. an outgoing draft message). */
  editable?: boolean;
  /** Preview images for `image` artifacts, one or more; the card shows every one. */
  images?: Array<{ src: string; caption?: string }>;
  /** Compact aligned comparison table for numeric trade-offs (avoids burying numbers in prose). */
  table?: {
    columns: string[];
    rows: Array<{ label: string; values: string[] }>;
  };
}

export interface InboxItem {
  id: string;
  kind: InboxItemKind;
  /** Optional custom kind label for `plugin` items (e.g. `Overdue`, `Due soon`). */
  kindLabel?: string;
  /** What the user needs to supply on a `decision` or `plugin` card. */
  requestKind?: InboxItemRequestKind;
  glyph: InboxGlyphKind;
  priority: boolean;
  /** Short cost-of-waiting reason when `priority` is true (e.g. "Blocks 2 workers"). */
  priorityReason?: string | null;
  conversationId: string;
  projectTitle: string;
  /** The project or standalone session the item belongs to; absent on plugin items. */
  project?: ProjectRef | null;
  /** Where that project stands and which open thread the item is about, as Jobs shows it. */
  projectContext?: ProjectContext | null;
  title: string;
  reason: string;
  /** Legacy free-text detail; rendered when structured `context` bullets are not supplied. */
  detail?: string | null;
  /** Two to four concise cold-read facts so the item makes sense without reading the chat history. */
  context?: string[];
  /** Compact aligned metric rows (avoids burying numbers and deltas in prose). */
  metrics?: InboxMetric[];
  /** Inline draft, snippet or visual artifact to judge in place. */
  artifact?: InboxArtifact | null;
  /** Quiet one-line reason a person is needed rather than the agent acting on its own. */
  whyHuman?: string | null;
  /** What the agent will do if unanswered, and when. */
  ifUnanswered?: string | null;
  since: number;
  href?: string;
  /** A plugin item's outside source, listed under its own heading below the user's projects. */
  section?: InboxSectionRef;
  /** A plugin item's list-row title, when `title` (the full question) is long. */
  shortTitle?: string;
  /** What a plugin item is about, under its section's name in the detail (e.g. a Fleet task's name). */
  subtitle?: string;
  /** A plugin item's page outside Lattice (http or https), opened in a new tab. */
  external?: { url: string; label: string };
  /** A pull request a plugin item is about (http or https). */
  prLink?: { label: string; url: string };
  /** An outside item's earlier turns, oldest first, shown above its card. */
  thread?: InboxTurn[];
  /** The outside source is working on what the user last sent; nothing waits on the user. */
  working?: { since: number; url?: string; label?: string };
  /** On a failing pull request: its repo's short name, number and failed checks (empty when not read). */
  pr?: { repo: string; number: number; failedChecks: string[] };
  action?:
    | {
        kind: 'decision';
        decisionId: string;
        question: string;
        /** Empty on an `info` or `access` card the user answers in their own words. */
        options: InboxOption[];
        threadSeq?: number;
        canPark?: boolean;
      }
    | {
        kind: 'retry';
        errorMessage: string;
        circuitBroken?: boolean;
      }
    | {
        kind: 'open';
        label: string;
      }
    | {
        kind: 'plugin';
        pluginId: string;
        itemId: string;
        /**
         * Options that name a `question` are answered together: one pick per
         * question, sent as their ids joined with `,`.
         */
        options: Array<{ id: string; label: string; description?: string; recommended?: boolean; question?: string }>;
        /** Shows a reply box whose text is sent as option `reply` with a `note`. */
        allowReply?: boolean;
        replyPlaceholder?: string;
        /** False hides Dismiss; absent means true. */
        dismissible?: boolean;
      };
}

/** An outside source's heading in Work. */
export interface InboxSectionRef {
  id: string;
  label: string;
  icon?: 'fleet';
  /** The source's own logo, a path under its plugin's `/api/plugins/<id>/`. */
  iconUrl?: string;
  /** When Lattice last read the source. */
  syncedAt?: number;
}

/** One earlier turn on an outside item's thread. */
export interface InboxTurn {
  from: 'you' | 'source';
  at: number;
  text: string;
  via?: string;
}

export interface InboxFeedResponse {
  /** Includes each question waiting on the user, for readers other than the page, which lists those from `decisions`. */
  items: InboxItem[];
  /** The Decisions list without its History (`GET /api/inbox/decisions/history`). */
  decisions: DecisionRecord[];
  priorityCount: number;
  totalCount: number;
  generatedAt: number;
}
