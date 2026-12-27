import type { ReactNode } from 'react';
import type { AttachmentBlock } from '../../hooks/useAttachments.js';
import type { ComposerPastedSpan } from './pasted-spans.js';

export interface FileSystemEntry {
  name: string;
  type: 'file' | 'directory';
  depth?: number;
}

export interface Command {
  name: string;
  type: 'builtin' | 'custom';
  description?: string;
  argumentHint?: string;
}

/** One `:shortcode` suggestion: the emoji inserted and the name it matched. */
export interface EmojiSuggestion {
  emoji: string;
  shortcode: string;
}

export interface ComposerCoreConfig {
  value?: string;
  /** Called with the new text and where the caret sits in it after the change. */
  onChange?: (value: string, cursor: number) => void;
  /**
   * The composer empties itself at once. Resolve false if the message was not
   * accepted: its text and attachments then go back in the draft it came from,
   * ahead of anything added since.
   */
  onSubmit: (
    message: string,
    options?: {
      workingDirectory?: string;
      attachments?: AttachmentBlock[];
      /** The long pastes in `message`, so the thread can show each one closed; the text is unchanged. */
      pastes?: ComposerPastedSpan[];
      model?: string;
      effort?: string;
    },
  ) => void | Promise<boolean | void>;
  placeholder?: string;
  isLoading?: boolean;
  disabled?: boolean;
  sessionId?: string;
  /**
   * Permit submitting with no typed text and no attachments. For hosts whose
   * outgoing message carries out-of-band content (e.g. pending annotations) —
   * the host receives an empty string and supplies the content itself.
   */
  allowEmptySubmit?: boolean;
  /**
   * Attributes set on the editable text element, after the toolkit's own, so a
   * host can name it, give it an id or make it a combobox for its own
   * suggestion list. Changes apply live.
   */
  inputAttributes?: Record<string, string>;
}

export interface ComposerFeatureConfig {
  enableAttachments?: boolean;
  enableFileAutocomplete?: boolean;
  showStatusBar?: boolean;
  /** When true, shows the menu toggle button and renders menuSlot when open. */
  showMenu?: boolean;
}

export interface ComposerRuntimeConfig {
  isSessionActive?: boolean;
  isSessionConnected?: boolean;
  isStopRequested?: boolean;
  isInitializing?: boolean;
  /** Provider-confirmed context compaction is in progress. */
  isCompacting?: boolean;
  /**
   * Work is still outstanding that will make the session speak again without
   * the user typing — a bash task, a subagent, a scheduled wake-up. The turn
   * has ended, so the session is not Working, but it is not Ready either.
   */
  hasBackgroundTasks?: boolean;
  /**
   * The turn is running but held on the user's answer to a question it
   * asked. The status reads as waiting on the user rather than Working.
   */
  awaitingAnswer?: boolean;
  /**
   * The turn is running but has nothing to do until work the agent started
   * finishes. The status reads as `backgroundTaskLabel` rather than Working;
   * Stop stays, because the turn is still open.
   */
  isTurnWaiting?: boolean;
  /**
   * What to call that work in the status bar. Hosts that can tell the kinds
   * apart pass their own wording ("Waiting for subagent"); the default suits a
   * host that only tracks bash tasks.
   */
  backgroundTaskLabel?: string;
  scheduledWakeup?: { reason: string; expectedAt: number; delaySecs: number };
  sessionStartTime?: number;
  fileSystemEntries?: FileSystemEntry[];
  onFetchFileSystem?: (directory: string) => Promise<FileSystemEntry[]>;
  availableCommands?: Command[];
  onFetchCommands?: (workingDirectory?: string) => Promise<Command[]>;
  queuedMessages?: Array<{
    id: string;
    content: string;
    timestamp: string;
    status?: 'pending' | 'dispatching';
  }>;
  sessionUsage?: {
    inputTokens: number;
    outputTokens: number;
    cacheCreationInputTokens: number;
    cacheReadInputTokens: number;
    contextTokens?: number;
  } | null;
  /** Model id currently serving the session (from the latest assistant message). */
  sessionModel?: string | null;
  /** True when the serving model differs from the session's configured model
   *  (provider capacity fallback, e.g. Fable → Opus). */
  sessionModelFallback?: boolean;
  /** How to name `sessionModel` when the badge is not a selector; defaults to the id with Claude's prefix and date dropped. */
  sessionModelLabel?: string;
  /** Models the user may pick from. When non-empty and onModelChange is
   *  provided, the model badge becomes an interactive selector. */
  availableModels?: Array<{
    id: string;
    label: string;
    description?: string;
    isDefault?: boolean;
    /** Listed behind a collapsed "Other models" row instead of with the rest. */
    other?: boolean;
    /** A small mark for who serves the model: shown on the menu button, and as the group's tab in the rail layout. */
    icon?: ReactNode;
    /** Who serves the model, e.g. 'Claude'; the rail layout shows one group at a time. */
    group?: string;
    /** A faint second line under the label in the rail layout, such as the server's host. */
    detail?: string;
    /** Effort levels this model supports (lowest → highest). When present on models in a group, the rail menu renders the 2D Model × Effort pad. */
    efforts?: string[];
    /** Default effort level id for this model (used by the 2D pad and badge). */
    defaultEffort?: string;
  }>;
  /** 'rows' (the default) lists every model; 'rail' shows one group at a time beside a column of group marks. */
  modelMenuLayout?: 'rows' | 'rail';
  /** Rail layout: the group whose models take a reasoning effort, so the menu
   *  keeps room for it before one of them is picked. */
  effortGroup?: string;
  /** A plain line shown at the foot of the model menu, such as where its list came from. */
  modelMenuNote?: string;
  /** The model id the user has chosen; null/undefined means "server default". */
  selectedModel?: string | null;
  /** Called when the user picks a model; null means "revert to default". The
   *  second argument is the picked option's id, even when it is a default. */
  onModelChange?: (modelId: string | null, optionId?: string) => void;
  /** Reasoning-effort levels the user may pick from (a second selectable
   *  dimension for providers that expose it). When non-empty and onModelChange
   *  is provided, the menu renders a second "Reasoning" radio section. */
  availableEfforts?: Array<{ id: string; label: string; shortLabel?: string; description?: string; isDefault?: boolean }>;
  /** Rail layout: reasoning-effort levels per model group (keyed by `model.group`),
   *  so switching tabs shows a group's Reasoning controls / 2D effort axis before
   *  picking a model from it. */
  availableEffortsByGroup?: Record<string, Array<{ id: string; label: string; shortLabel?: string; description?: string; isDefault?: boolean }>>;
  /** The effort id the user has chosen; null/undefined means "default". */
  selectedEffort?: string | null;
  /** Called when the user picks an effort; null means "revert to default". In
   *  the rail layout, the second argument names the viewed group. */
  onEffortChange?: (effortId: string | null, group?: string) => void;
  /** Atomic model + effort pick from the 2D pad. Falls back to onModelChange + onEffortChange when omitted. */
  onModelAndEffortChange?: (modelId: string | null, effortId: string | null, meta: { optionId: string; group?: string }) => void;
}

export interface ComposerProps {
  core?: ComposerCoreConfig;
  features?: ComposerFeatureConfig;
  workingDirectory?: string;
  permissionConfig?: {
    onStop?: () => void | Promise<void>;
    onInterrupt?: () => void | Promise<void>;
  };
  runtimeConfig?: ComposerRuntimeConfig;
  /** Extra class names applied to the root wrapper. */
  className?: string;
  /**
   * Render prop for the menu area below the input.
   * Called when showMenu is enabled and the menu is open.
   * Return your menu UI; use onClose to dismiss.
   */
  renderMenu?: (props: { onClose: () => void }) => React.ReactNode;
  /**
   * Render prop for extra status-bar content, placed immediately after the
   * model badge and before the token-usage badge.
   *
   * Host apps use this to surface their own compact session state next to the
   * model. Nothing is rendered when the prop is absent, so consumers that do
   * not pass it are unaffected.
   */
  renderStatusExtra?: () => React.ReactNode;
  /**
   * Render host-app actions immediately before the send button.
   *
   * This is deliberately a generic slot: products can add one compact
   * composer action without enabling the toolkit's expandable menu or
   * teaching the shared component about product-specific concepts.
   */
  renderActionsExtra?: () => React.ReactNode;
  /**
   * Render host-app actions on the left of the foot, after the attach button.
   * Pair with `ComposerRef.insertText` for pickers that write into the input.
   */
  renderLeadingActions?: () => React.ReactNode;
  /**
   * Emoji matching a `:shortcode` query, best first. Supplying it turns on
   * Slack-style autocomplete: `:` after a space or at the start, then two or
   * more name characters, opens a list; Enter or Tab picks, and Enter sends
   * only while the list is closed. A completed `:name:` that matches a
   * suggestion's shortcode exactly is replaced as you type the closing colon.
   */
  searchEmoji?: (query: string) => EmojiSuggestion[];
  /**
   * Stream large text files to the host instead of reading them into the
   * message. A text file over `overBytes` (and up to `maxBytes`, which then
   * replaces the 5MB cap for text) is passed to `upload` as it is attached;
   * the attachment is ready once `upload` resolves to an id, and its
   * AttachmentBlock carries that `uploadId` and no `textContent`.
   */
  largeTextFiles?: LargeTextFileUpload;
}

/** A kind of audio or video file. The extension decides; the MIME types are for a name without a known one. */
export interface RecordingFormat {
  extension: string;
  mimeTypes: string[];
}

export interface LargeTextFileUpload {
  /**
   * Recordings the host also takes. One is always passed to `upload`, whatever its
   * size, and named with its extension; its AttachmentBlock is a text one.
   */
  recordings?: RecordingFormat[];
  overBytes: number;
  maxBytes: number;
  upload: (file: File) => Promise<string>;
}

export interface ComposerRef {
  focusInput: () => void;
  /** Insert text at the caret, replacing any selection, and refocus the input. */
  insertText: (text: string) => void;
  /** Start of the selection, as an offset into the text (the caret when nothing is selected). */
  readonly selectionStart: number;
  /** End of the selection, as an offset into the text. */
  readonly selectionEnd: number;
  /** Select from `start` to `end` (equal for a caret), clamped to the text. Does not move focus. */
  setSelectionRange: (start: number, end: number) => void;
}
