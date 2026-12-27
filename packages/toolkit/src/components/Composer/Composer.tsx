import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Send, Loader2, Square, X, FileText, Video, ChevronUp, ChevronDown, Paperclip, Image, Plus, Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../ui/tooltip.js';
import { cn } from '../../utils/cn.js';
import { storage } from '../../utils/storage.js';
import { ComposerEditor, type ComposerInputHandle } from './composer-editor.js';
import { useLocalStorage } from '../../hooks/useLocalStorage.js';
import { useAttachments } from '../../hooks/useAttachments.js';
import { restoreUnsent, showsDraft, withUnsent } from './unsent-draft.js';
import { AutocompleteDropdown } from './AutocompleteDropdown.js';
import { ModelMenu, resolveModelSelection } from './ModelMenu.js';
import { isLongPaste, pastedSpansForSubmit, pastedTextAsInserted, shiftPastedRanges, type PastedRange } from './pasted-spans.js';
import type { ComposerProps, ComposerRef, FileSystemEntry, Command, EmojiSuggestion } from './types.js';
import { HoldRing, useHoldPress } from '../../tactile/hold.js';

interface AutocompleteState {
  isActive: boolean;
  triggerIndex: number;
  query: string;
  suggestions: FileSystemEntry[] | Command[] | EmojiSuggestion[];
  focusedIndex: number;
  type: 'file' | 'command' | 'emoji';
}

// `:` at the start or after anything but a letter, digit or colon (so not in
// `10:30` or `http://`, but straight after another emoji), then the name typed
// so far. Two characters before the list opens, as in Slack, so a lone colon
// or a smiley like `:)` never pops it.
const EMOJI_QUERY = /(^|[^a-z0-9_:])(:([a-z0-9_+-]{2,}))$/i;
// The same, closed with a second colon: `:tada:` becomes 🎉 as it is typed.
const EMOJI_COMPLETE = /(^|[^a-z0-9_:])(:([a-z0-9_+-]+):)$/i;

// Per-session draft storage key
const getDraftStorageKey = (sessionId?: string) =>
  sessionId ? `composer-draft-${sessionId}` : 'composer-draft-home';

function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return `${tokens}`;
}

function formatModelName(model: string): string {
  return model.replace(/^claude-/, '').replace(/-\d{8}$/, '');
}

// Input auto-grow cap: 8 rows of text, then it scrolls.
// text-sm (14px) x leading-relaxed (1.625) = 22.75px per row, plus 16px of
// vertical padding: 8 x 22.75 + 16 = 198.
const INPUT_MAX_HEIGHT_PX = 198;

/*
 * Touch targets.
 *
 * The composer's icon buttons are deliberately 32px so the bar stays dense, but
 * 32px is below the 44x44 minimum in Apple's HIG and WCAG 2.5.5. These classes
 * keep the 32px visual box and grow only the *tappable* area, using a centred
 * absolutely-positioned pseudo-element. Because it is out of flow, nothing
 * reflows — the button occupies exactly the same space it did before.
 *
 * `w-full` + `min-w-11` means "at least 44px wide, but never narrower than the
 * button itself", so it also fits the wider Stop button in its "Stopping" state.
 */
const TOUCH_TARGET_44 =
  "relative before:absolute before:top-1/2 before:left-1/2 before:h-11 before:w-full before:min-w-11 " +
  "before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']";

/*
 * Smaller variant for the attachment chip's remove button. The chip is only
 * ~26px tall, so a 44px target would spill past the chip strip and turn taps on
 * the text box below it into "remove attachment" — a destructive misfire. 32x32
 * quadruples the tappable area while staying inside the strip.
 */
const TOUCH_TARGET_32 =
  "relative before:absolute before:top-1/2 before:left-1/2 before:h-8 before:w-8 " +
  "before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']";

const ACCEPTED_FILE_TYPES =
  'image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain,text/markdown,text/csv,text/html,text/css,text/javascript,application/json,application/xml,text/xml,.json,.md,.txt,.csv,.html,.css,.js,.ts,.yaml,.yml';

/**
 * Stop, with two weights. A tap asks the session to stop, as it always has.
 * Holding until the ring closes force-kills it, which is the only way to
 * reach force-kill without a keyboard; letting go early does nothing.
 */
function StopButton({ requested, className, onStop, onForce }: {
  requested: boolean;
  className: string;
  onStop?: () => void | Promise<void>;
  onForce?: () => void | Promise<void>;
}): React.JSX.Element {
  const hold = useHoldPress({
    onTap: () => { void onStop?.(); },
    onHold: onForce ? () => { void onForce(); } : undefined,
  });
  const label = requested ? 'Stop requested' : 'Stop session';
  return (
    <button
      type="button"
      className={cn(
        'tac-press tac-hold',
        className,
        requested
          ? 'text-composer-caution'
          : 'text-composer-text [@media(hover:hover)]:hover:bg-composer-danger/15 [@media(hover:hover)]:hover:text-composer-danger',
        requested && !onForce ? 'cursor-default' : 'cursor-pointer',
      )}
      {...hold}
      data-testid="stop-button"
      aria-label={onForce ? `${label}. Hold to force stop` : label}
      title={onForce ? 'Hold to force stop' : undefined}
    >
      {onForce && <HoldRing />}
      {requested ? <Loader2 size={14} className="animate-spin" /> : <Square size={12} fill="currentColor" />}
    </button>
  );
}

export const Composer = forwardRef<ComposerRef, ComposerProps>(function Composer(
  props: ComposerProps,
  ref: React.Ref<ComposerRef>,
) {
  const onSubmit = props.core?.onSubmit ?? (() => {});
  const controlledValue = props.core?.value;
  const onControlledChange = props.core?.onChange;
  const placeholder = props.core?.placeholder ?? 'Type a message...';
  const disabled = props.core?.disabled ?? false;
  const sessionId = props.core?.sessionId;
  const allowEmptySubmit = props.core?.allowEmptySubmit ?? false;

  const enableAttachments = props.features?.enableAttachments ?? true;
  const enableFileAutocomplete = props.features?.enableFileAutocomplete ?? false;
  const showStatusBar = props.features?.showStatusBar ?? true;
  const showMenu = props.features?.showMenu ?? false;

  const workingDirectory = props.workingDirectory ?? '';
  const onStop = props.permissionConfig?.onStop;
  const onInterrupt = props.permissionConfig?.onInterrupt;
  const renderStatusExtra = props.renderStatusExtra;
  const renderActionsExtra = props.renderActionsExtra;
  const renderLeadingActions = props.renderLeadingActions;
  const searchEmoji = props.searchEmoji;

  const isSessionActive = props.runtimeConfig?.isSessionActive ?? false;
  const awaitingAnswer = isSessionActive && (props.runtimeConfig?.awaitingAnswer ?? false);
  const isTurnWaiting = isSessionActive && (props.runtimeConfig?.isTurnWaiting ?? false);
  const isSessionConnected = props.runtimeConfig?.isSessionConnected ?? isSessionActive;
  const isStopRequested = props.runtimeConfig?.isStopRequested ?? false;
  const isInitializing = props.runtimeConfig?.isInitializing ?? false;
  const isCompacting = props.runtimeConfig?.isCompacting ?? false;
  const hasBackgroundTasks = props.runtimeConfig?.hasBackgroundTasks ?? false;
  const backgroundTaskLabel =
    props.runtimeConfig?.backgroundTaskLabel ?? 'Waiting for background task';
  const sessionStartTime = props.runtimeConfig?.sessionStartTime;
  const fileSystemEntries = props.runtimeConfig?.fileSystemEntries ?? [];
  const onFetchFileSystem = props.runtimeConfig?.onFetchFileSystem;
  const availableCommands = props.runtimeConfig?.availableCommands ?? [];
  const onFetchCommands = props.runtimeConfig?.onFetchCommands;
  const queuedMessages = props.runtimeConfig?.queuedMessages ?? [];
  const sessionUsage = props.runtimeConfig?.sessionUsage ?? null;
  const sessionModel = props.runtimeConfig?.sessionModel ?? null;
  const sessionModelFallback = props.runtimeConfig?.sessionModelFallback ?? false;
  const sessionModelLabel = props.runtimeConfig?.sessionModelLabel;
  const selectedModel = props.runtimeConfig?.selectedModel ?? null;
  const selectedEffort = props.runtimeConfig?.selectedEffort ?? null;
  const {
    isModelSelectorEnabled,
    effectiveModelId,
    effectiveModel,
    activeEfforts,
    badgeEffortLabel,
  } = resolveModelSelection(props.runtimeConfig);
  const effortProvided = activeEfforts.length > 0;

  // ── Status derivation ──

  const currentStatus = isInitializing
    ? 'Starting'
    : isStopRequested
      ? 'Stopping'
      : isCompacting
        ? 'Compacting context'
      : awaitingAnswer
        ? 'Waiting for your answer'
      : isTurnWaiting
        ? backgroundTaskLabel
      : isSessionActive
        ? 'Working'
        : hasBackgroundTasks && isSessionConnected
          ? backgroundTaskLabel
          : isSessionConnected
            ? 'Ready'
            : 'Off';

  const prevStatusRef = useRef(currentStatus);
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = currentStatus;
    if (prev === currentStatus) return;
    if (prev === 'Ready' && currentStatus === 'Starting') {
      console.error(
        `[Composer] ILLEGAL STATUS TRANSITION: ${prev} → ${currentStatus}. ` +
          `Ready means the process is alive, Starting means starting a new one.\n` +
          `  isSessionActive=${isSessionActive}, isSessionConnected=${isSessionConnected}, ` +
          `isInitializing=${isInitializing}, isStopRequested=${isStopRequested}`,
      );
    }
  }, [currentStatus, isSessionActive, isSessionConnected, isInitializing, isStopRequested]);

  // ── Draft persistence ──

  const draftStorageKey = getDraftStorageKey(sessionId);

  // ── Attachments ──

  const {
    attachments,
    addFiles,
    removeAttachment,
    clearAll: clearAttachments,
    getContentBlocks,
    isProcessing: isProcessingAttachments,
    hasAttachments,
    error: attachmentError,
  } = useAttachments(props.largeTextFiles, draftStorageKey);

  const [storedDraft, setStoredDraft] = useLocalStorage<string>(draftStorageKey, '');

  const [uncontrolledValue, setUncontrolledValue] = useState(storedDraft);
  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue;
  /** `cursor` is where the caret will be once the change lands; it defaults to the end of the text. */
  const setValue = (newValue: string, cursor: number = newValue.length) => {
    if (controlledValue === undefined) setUncontrolledValue(newValue);
    onControlledChange?.(newValue, cursor);
  };

  useEffect(() => {
    if (controlledValue === undefined) setStoredDraft(uncontrolledValue);
  }, [uncontrolledValue, setStoredDraft, controlledValue]);

  useEffect(() => {
    if (controlledValue === undefined) setUncontrolledValue(storedDraft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey]);

  // ── Long pastes ──
  // Each long paste's range in `value`, carried through every later edit and
  // sent with the message so the thread can show it closed. A paste is
  // recorded once the text it was inserted into is the current value.

  const pastedRangesRef = useRef<PastedRange[]>([]);
  const pendingPasteRef = useRef<{ start: number; text: string } | null>(null);
  const previousValueRef = useRef(value);
  useEffect(() => {
    const previous = previousValueRef.current;
    previousValueRef.current = value;
    if (previous === value) return;
    let ranges = shiftPastedRanges(previous, value, pastedRangesRef.current);
    const pending = pendingPasteRef.current;
    pendingPasteRef.current = null;
    if (pending && value.slice(pending.start, pending.start + pending.text.length) === pending.text) {
      const pasted = { start: pending.start, end: pending.start + pending.text.length };
      ranges = [...ranges.filter((range) => range.end <= pasted.start || range.start >= pasted.end), pasted];
    }
    pastedRangesRef.current = ranges;
  }, [value]);
  useEffect(() => {
    pastedRangesRef.current = [];
  }, [draftStorageKey]);

  // ── Local state ──

  const [localFileSystemEntries, setLocalFileSystemEntries] = useState<FileSystemEntry[]>([]);
  const [localCommands, setLocalCommands] = useState<Command[]>([]);
  const effectiveFileSystemEntries =
    localFileSystemEntries.length > 0 ? localFileSystemEntries : fileSystemEntries;
  const effectiveCommands = localCommands.length > 0 ? localCommands : availableCommands;

  const [autocomplete, setAutocomplete] = useState<AutocompleteState>({
    isActive: false,
    triggerIndex: -1,
    query: '',
    suggestions: [],
    focusedIndex: -1,
    type: 'file',
  });

  const inputRef = useRef<ComposerInputHandle>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileSystemFetchInFlightRef = useRef<Promise<FileSystemEntry[]> | null>(null);
  const commandsFetchInFlightRef = useRef<Promise<Command[]> | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [queueDialogOpen, setQueueDialogOpen] = useState(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  // True while the foot's badge strip has more to scroll to on its right.
  const [badgesClipped, setBadgesClipped] = useState(false);
  const badgesElRef = useRef<HTMLDivElement | null>(null);
  const badgesObserverRef = useRef<ResizeObserver | null>(null);
  const measureBadges = useCallback((el: HTMLElement) => {
    setBadgesClipped(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);
  const badgesRef = useCallback((el: HTMLDivElement | null) => {
    badgesObserverRef.current?.disconnect();
    badgesObserverRef.current = null;
    badgesElRef.current = el;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureBadges(el));
    observer.observe(el);
    badgesObserverRef.current = observer;
  }, [measureBadges]);
  // A badge appearing inside an already-full strip does not resize the strip,
  // so re-measure after every render as well.
  useEffect(() => {
    if (badgesElRef.current) measureBadges(badgesElRef.current);
  });
  const modelTriggerRef = useRef<HTMLButtonElement>(null);

  // ── Elapsed time ──

  const [elapsedTime, setElapsedTime] = useState<string>('0:00');
  const [hasSessionStartTime, setHasSessionStartTime] = useState(false);

  useEffect(() => {
    setLocalFileSystemEntries([]);
    setLocalCommands([]);
    fileSystemFetchInFlightRef.current = null;
    commandsFetchInFlightRef.current = null;
  }, [workingDirectory]);

  const isSessionAlive = isSessionActive || isSessionConnected;
  useEffect(() => {
    if (!isSessionAlive) {
      setElapsedTime('0:00');
      setHasSessionStartTime(false);
      return;
    }
    if (!sessionStartTime) {
      setHasSessionStartTime(false);
      return;
    }

    setHasSessionStartTime(true);
    const updateElapsed = () => {
      const elapsed = Math.floor((Date.now() - sessionStartTime) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;
      setElapsedTime(`${minutes}:${seconds.toString().padStart(2, '0')}`);
    };

    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);
    return () => clearInterval(interval);
  }, [isSessionAlive, sessionStartTime]);

  // ── Model selector ──

  const closeModelMenu = useCallback((returnFocus: boolean) => {
    setIsModelMenuOpen(false);
    if (returnFocus) modelTriggerRef.current?.focus();
  }, []);


  // ── Ref ──

  useImperativeHandle(ref, () => ({
    focusInput: () => inputRef.current?.focus(),
    insertText: (text: string) => {
      const input = inputRef.current;
      if (!input) return;
      const start = input.selectionStart;
      const end = input.selectionEnd;
      setValue(input.value.substring(0, start) + text + input.value.substring(end), start + text.length);
      resetAutocomplete();
      placeCaret(start + text.length);
    },
    get selectionStart() {
      return inputRef.current?.selectionStart ?? 0;
    },
    get selectionEnd() {
      return inputRef.current?.selectionEnd ?? 0;
    },
    setSelectionRange: (start: number, end: number) => inputRef.current?.setSelectionRange(start, end),
  }));

  // ── Fetch helpers ──

  const fetchFileSystemEntries = useCallback(async (): Promise<FileSystemEntry[]> => {
    if (!enableFileAutocomplete || !onFetchFileSystem) return [];
    if (!workingDirectory || workingDirectory === 'Select directory') return [];
    if (fileSystemFetchInFlightRef.current) return fileSystemFetchInFlightRef.current;

    const request = onFetchFileSystem(workingDirectory)
      .then((entries) => {
        setLocalFileSystemEntries(entries);
        return entries;
      })
      .catch((error) => {
        console.error('Failed to fetch file system entries:', error);
        return [];
      })
      .finally(() => {
        fileSystemFetchInFlightRef.current = null;
      });

    fileSystemFetchInFlightRef.current = request;
    return request;
  }, [enableFileAutocomplete, onFetchFileSystem, workingDirectory]);

  const fetchCommands = useCallback(async (): Promise<Command[]> => {
    if (!onFetchCommands) return [];
    if (commandsFetchInFlightRef.current) return commandsFetchInFlightRef.current;

    const request = onFetchCommands(
      workingDirectory !== 'Select directory' ? workingDirectory : undefined,
    )
      .then((commands) => {
        setLocalCommands(commands);
        return commands;
      })
      .catch((error) => {
        console.error('Failed to fetch commands:', error);
        return [];
      })
      .finally(() => {
        commandsFetchInFlightRef.current = null;
      });

    commandsFetchInFlightRef.current = request;
    return request;
  }, [onFetchCommands, workingDirectory]);

  // Fetch on focus
  const handleInputFocus = () => {
    if (enableFileAutocomplete && onFetchFileSystem) void fetchFileSystemEntries();
    if (onFetchCommands) void fetchCommands();
  };

  // ── Autocomplete ──

  const detectAutocomplete = (val: string, cursorPosition: number) => {
    const beforeCursor = val.substring(0, cursorPosition);
    const lastAtIndex = beforeCursor.lastIndexOf('@');
    if (lastAtIndex === -1) return null;

    const afterAt = beforeCursor.substring(lastAtIndex + 1);
    if (afterAt.includes(' ') || afterAt.includes('\n')) return null;

    return { triggerIndex: lastAtIndex, query: afterAt, type: 'file' as const };
  };

  const detectSlashCommandAutocomplete = (val: string, cursorPosition: number) => {
    const beforeCursor = val.substring(0, cursorPosition);
    const lastSlashIndex = beforeCursor.lastIndexOf('/');
    if (lastSlashIndex === -1) return null;

    const beforeSlash = beforeCursor.substring(0, lastSlashIndex);
    if (beforeSlash.trim() !== '' && !beforeSlash.endsWith('\n') && !beforeSlash.endsWith(' '))
      return null;

    const afterSlash = beforeCursor.substring(lastSlashIndex + 1);
    if (afterSlash.includes(' ') || afterSlash.includes('\n')) return null;

    return { triggerIndex: lastSlashIndex, query: afterSlash, type: 'command' as const };
  };

  const detectEmojiAutocomplete = (val: string, cursorPosition: number) => {
    if (!searchEmoji) return null;
    const match = EMOJI_QUERY.exec(val.substring(0, cursorPosition));
    if (!match) return null;
    return {
      triggerIndex: cursorPosition - match[2].length,
      query: match[3],
      type: 'emoji' as const,
    };
  };

  /** A just-closed `:name:` whose name is an exact shortcode, as the emoji. */
  const completedEmoji = (val: string, cursorPosition: number) => {
    if (!searchEmoji) return null;
    const match = EMOJI_COMPLETE.exec(val.substring(0, cursorPosition));
    if (!match) return null;
    const name = match[3].toLowerCase();
    const hit = searchEmoji(name).find((s) => s.shortcode.toLowerCase() === name);
    return hit ? { start: cursorPosition - match[2].length, emoji: hit.emoji } : null;
  };

  const placeCaret = (position: number) => {
    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.setSelectionRange(position, position);
        inputRef.current.focus();
      }
    }, 0);
  };

  const filterSuggestions = (query: string): FileSystemEntry[] => {
    if (!effectiveFileSystemEntries) return [];
    if (!query) return effectiveFileSystemEntries.slice(0, 50);
    const lowerQuery = query.toLowerCase();
    return effectiveFileSystemEntries
      .filter((entry) => entry.name.toLowerCase().includes(lowerQuery))
      .slice(0, 50);
  };

  const filterCommandSuggestions = (query: string): Command[] => {
    if (!effectiveCommands) return [];
    if (!query) return effectiveCommands.slice(0, 50);
    const lowerQuery = query.toLowerCase();
    return effectiveCommands
      .filter((command) => command.name.toLowerCase().includes(lowerQuery))
      .slice(0, 50);
  };

  const resetAutocomplete = () => {
    setAutocomplete({
      isActive: false,
      triggerIndex: -1,
      query: '',
      suggestions: [],
      focusedIndex: -1,
      type: 'file',
    });
  };

  const handleAutocompleteSelection = (selection: string) => {
    if (!inputRef.current) return;
    const cursorPos = inputRef.current.selectionStart;

    if (autocomplete.type === 'emoji') {
      // The emoji replaces the whole `:query`; the trailing space ends the
      // word so the next keystroke starts fresh.
      setValue(
        value.substring(0, autocomplete.triggerIndex) + selection + ' ' + value.substring(cursorPos),
        autocomplete.triggerIndex + selection.length + 1,
      );
      resetAutocomplete();
      placeCaret(autocomplete.triggerIndex + selection.length + 1);
    } else if (autocomplete.type === 'command') {
      const newText =
        value.substring(0, autocomplete.triggerIndex) +
        selection +
        ' ' +
        value.substring(cursorPos);
      setValue(newText, autocomplete.triggerIndex + selection.length + 1);
      resetAutocomplete();
      setTimeout(() => {
        if (inputRef.current) {
          const newCursorPos = autocomplete.triggerIndex + selection.length + 1;
          inputRef.current.setSelectionRange(newCursorPos, newCursorPos);
          inputRef.current.focus();
        }
      }, 0);
    } else {
      const newText =
        value.substring(0, autocomplete.triggerIndex + 1) +
        selection +
        ' ' +
        value.substring(cursorPos);
      setValue(newText, autocomplete.triggerIndex + 1 + selection.length + 1);
      resetAutocomplete();
      setTimeout(() => {
        if (inputRef.current) {
          const newCursorPos = autocomplete.triggerIndex + 1 + selection.length + 1;
          inputRef.current.setSelectionRange(newCursorPos, newCursorPos);
          inputRef.current.focus();
        }
      }, 0);
    }
  };

  // ── Text input ──

  const handleTextChange = (newValue: string, cursorPos: number) => {
    setValue(newValue, cursorPos);

    const completed = completedEmoji(newValue, cursorPos);
    if (completed) {
      setValue(
        newValue.substring(0, completed.start) + completed.emoji + newValue.substring(cursorPos),
        completed.start + completed.emoji.length,
      );
      resetAutocomplete();
      placeCaret(completed.start + completed.emoji.length);
      return;
    }

    const emojiAutocompleteInfo = detectEmojiAutocomplete(newValue, cursorPos);
    if (emojiAutocompleteInfo) {
      const suggestions = searchEmoji!(emojiAutocompleteInfo.query);
      // No matches: stay closed so Enter still sends.
      if (suggestions.length > 0) {
        setAutocomplete((prev) => ({
          isActive: true,
          triggerIndex: emojiAutocompleteInfo.triggerIndex,
          query: emojiAutocompleteInfo.query,
          suggestions,
          type: 'emoji',
          // A new query means a new list; start the highlight at the top.
          focusedIndex: prev.type === 'emoji' && prev.isActive && prev.query === emojiAutocompleteInfo.query
            ? prev.focusedIndex
            : 0,
        }));
        return;
      }
    }

    const commandAutocompleteInfo = detectSlashCommandAutocomplete(newValue, cursorPos);
    if (commandAutocompleteInfo && onFetchCommands) {
      if (effectiveCommands.length === 0) void fetchCommands();
      const suggestions = filterCommandSuggestions(commandAutocompleteInfo.query);
      setAutocomplete((prev) => ({
        isActive: true,
        triggerIndex: commandAutocompleteInfo.triggerIndex,
        query: commandAutocompleteInfo.query,
        suggestions,
        type: commandAutocompleteInfo.type,
        focusedIndex:
          prev.focusedIndex >= 0 && prev.focusedIndex < suggestions.length
            ? prev.focusedIndex
            : -1,
      }));
      return;
    }

    if (enableFileAutocomplete) {
      const fileAutocompleteInfo = detectAutocomplete(newValue, cursorPos);
      if (fileAutocompleteInfo) {
        if (effectiveFileSystemEntries.length === 0) void fetchFileSystemEntries();
        const suggestions = filterSuggestions(fileAutocompleteInfo.query);
        setAutocomplete((prev) => ({
          isActive: true,
          triggerIndex: fileAutocompleteInfo.triggerIndex,
          query: fileAutocompleteInfo.query,
          suggestions,
          type: fileAutocompleteInfo.type,
          focusedIndex:
            prev.focusedIndex >= 0 && prev.focusedIndex < suggestions.length
              ? prev.focusedIndex
              : -1,
        }));
        return;
      }
    }

    resetAutocomplete();
  };

  // ── Submit ──

  const putBackRef = useRef<(text: string) => void>(() => {});
  putBackRef.current = (text) => {
    const next = withUnsent(text, inputRef.current?.value ?? value);
    setValue(next);
    storage.set(draftStorageKey, next);
  };
  useEffect(() => showsDraft(draftStorageKey, (text) => putBackRef.current(text)), [draftStorageKey]);

  const handleSubmit = () => {
    const currentValue = inputRef.current?.value ?? value;
    const trimmedValue = currentValue.trim();
    if (!trimmedValue && !hasAttachments && !allowEmptySubmit) return;
    if (isProcessingAttachments) return;

    const attachmentBlocks = hasAttachments ? getContentBlocks() : undefined;
    const pastes = pastedSpansForSubmit(currentValue, pastedRangesRef.current);

    const accepted = onSubmit(trimmedValue, {
      workingDirectory: workingDirectory || undefined,
      attachments: attachmentBlocks,
      ...(pastes.length > 0 ? { pastes } : {}),
      ...(isModelSelectorEnabled ? { model: selectedModel ?? undefined } : {}),
      ...(effortProvided ? { effort: selectedEffort ?? undefined } : {}),
    });

    setValue('', 0);
    storage.set(draftStorageKey, '');
    clearAttachments();
    resetAutocomplete();
    void Promise.resolve(accepted).then((answer) => {
      if (answer === false) restoreUnsent(draftStorageKey, currentValue, attachments);
    });
  };

  // ── Keyboard ──

  const handleKeyDown = (e: KeyboardEvent) => {
    if (autocomplete.isActive) {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          if (autocomplete.suggestions.length > 0) {
            setAutocomplete((prev) => ({
              ...prev,
              focusedIndex:
                prev.focusedIndex < 0 ? 0 : (prev.focusedIndex + 1) % prev.suggestions.length,
            }));
          }
          break;
        case 'ArrowUp':
          e.preventDefault();
          if (autocomplete.suggestions.length > 0) {
            setAutocomplete((prev) => ({
              ...prev,
              focusedIndex:
                prev.focusedIndex < 0
                  ? prev.suggestions.length - 1
                  : prev.focusedIndex === 0
                    ? prev.suggestions.length - 1
                    : prev.focusedIndex - 1,
            }));
          }
          break;
        case 'Enter':
        case 'Tab':
          if (!e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            if (autocomplete.suggestions.length > 0) {
              const targetIndex =
                autocomplete.focusedIndex >= 0 ? autocomplete.focusedIndex : 0;
              const suggestion = autocomplete.suggestions[targetIndex];
              const suggestionName =
                autocomplete.type === 'emoji'
                  ? (suggestion as EmojiSuggestion).emoji
                  : autocomplete.type === 'command'
                    ? (suggestion as Command).name
                    : (suggestion as FileSystemEntry).name;
              handleAutocompleteSelection(suggestionName);
            }
          }
          break;
        case ' ':
          resetAutocomplete();
          break;
        case 'Escape':
          e.preventDefault();
          resetAutocomplete();
          setTimeout(() => inputRef.current?.focus(), 0);
          break;
      }
    } else if (e.key === 'Enter') {
      if (e.shiftKey) return; // Allow newline
      e.preventDefault();
      // One held down is still doing what it did before the composer had the caret.
      if (e.repeat) return;
      handleSubmit();
    } else if (e.key === 'c' && e.ctrlKey && (isSessionActive || isSessionConnected)) {
      e.preventDefault();
      void onInterrupt?.();
    }
  };

  // ── File attachment handlers ──

  const handlePaste = (e: ClipboardEvent, at: number): boolean => {
    const files = enableAttachments ? Array.from(e.clipboardData?.files ?? []) : [];
    if (files.length > 0) {
      e.preventDefault();
      addFiles(files);
      return true;
    }
    const text = pastedTextAsInserted(e.clipboardData?.getData('text/plain') ?? '');
    if (isLongPaste(text)) {
      pendingPasteRef.current = { start: at, text };
    }
    return false;
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!enableAttachments) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!enableAttachments) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!enableAttachments) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) addFiles(files);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(e.target.files);
      e.target.value = '';
    }
  };

  // ── Status ──
  // One short neutral label. Transitional states (starting / stopping /
  // compacting) get a spinner because they are the only ones the person is
  // waiting out; steady states are the word alone. A composer with nothing
  // running shows no word at all.

  const statusLabel = isInitializing
    ? 'Starting'
    : isStopRequested
      ? 'Stopping'
      : isCompacting
        ? 'Compacting context'
        : awaitingAnswer
          ? 'Waiting for your answer'
        : isTurnWaiting
          ? backgroundTaskLabel
        : isSessionActive
          ? 'Working'
          : hasBackgroundTasks && isSessionConnected
            ? backgroundTaskLabel
            : null;

  const isStatusSpinning = isInitializing || isStopRequested || isCompacting;

  const sendDisabled =
    (!value.trim() && !hasAttachments && !allowEmptySubmit) ||
    disabled ||
    isProcessingAttachments;

  // Foot-row controls share one shape: a 30px circle, quiet until hovered.
  const footButton =
    'flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full transition-colors duration-100';
  const footBadge =
    'flex h-7 items-center rounded-md px-2 text-xs text-composer-text-secondary transition-colors whitespace-nowrap';

  // ── Render ──

  return (
    <TooltipProvider>
      <div ref={composerRef} className={cn('w-full relative', props.className)}>
        {/* Hidden file input */}
        {enableAttachments && (
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={[ACCEPTED_FILE_TYPES, ...(props.largeTextFiles?.recordings ?? []).flatMap(({ extension, mimeTypes }) => [`.${extension}`, ...mimeTypes])].join(',')}
            className="hidden"
            onChange={handleFileInputChange}
          />
        )}

        {/* Main container: text above, controls below, one flat surface that
            steps up a shade while focused. */}
        <div
          data-composer-status={
            isInitializing ? 'starting'
            : isStopRequested ? 'stopping'
            : isCompacting ? 'compacting'
            : awaitingAnswer ? 'awaiting-answer'
            : isTurnWaiting ? 'waiting'
            : isSessionActive ? 'active'
            : isSessionConnected ? 'ready'
            : 'off'
          }
          className="relative rounded-[10px] bg-composer-surface transition-colors duration-200 focus-within:bg-composer-surface-elevated"
        >
          {/* Input area with drag-drop */}
          <div
            className={cn(
              'flex flex-col w-full cursor-text relative rounded-[10px]',
              isDragOver && 'ring-1 ring-composer-active/60 ring-inset',
            )}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* Drag overlay */}
            {isDragOver && (
              <div className="absolute inset-0 flex items-center justify-center rounded-[10px] bg-composer-surface-elevated/90 z-10 pointer-events-none">
                <div className="flex items-center gap-2 text-sm text-composer-text">
                  <Paperclip size={16} />
                  <span>Drop files to attach</span>
                </div>
              </div>
            )}

            {/* Attachment preview strip; also the only place a rejected file
                says why, so it shows when the error is all there is. */}
            {(hasAttachments || attachmentError) && (
              <div className="flex gap-1.5 px-3 pt-3 w-full overflow-x-auto">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative group flex-shrink-0 flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-md bg-composer-surface-elevated"
                  >
                    {att.type === 'image' ? (
                      <Image size={14} className="text-composer-text-secondary" />
                    ) : att.recording?.mimeTypes[0]?.startsWith('video/') ? (
                      <Video size={14} className="text-composer-text-secondary" />
                    ) : (
                      <FileText size={14} className="text-composer-text-secondary" />
                    )}
                    <span className="text-xs text-composer-text max-w-[140px] truncate">
                      {att.name}
                    </span>
                    {att.status === 'processing' && (
                      <Loader2 size={12} className="animate-spin text-composer-text-secondary" />
                    )}
                    {att.status === 'error' && (
                      <span className="text-composer-danger text-xs">!</span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      aria-label={`Remove ${att.name}`}
                      className={cn(
                        TOUCH_TARGET_32,
                        'ml-0.5 p-0.5 rounded-sm text-composer-text-faint hover:text-composer-text transition-colors',
                      )}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {attachmentError && (
                  <span className="text-xs text-composer-danger self-center">
                    {attachmentError}
                  </span>
                )}
              </div>
            )}

            <ComposerEditor
              ref={inputRef}
              value={value}
              placeholder={placeholder}
              inputAttributes={props.core?.inputAttributes}
              disabled={disabled}
              maxHeight={INPUT_MAX_HEIGHT_PX}
              onChange={handleTextChange}
              onKeyDown={(e) => {
                handleKeyDown(e);
                return e.defaultPrevented;
              }}
              onPaste={handlePaste}
              onFocus={handleInputFocus}
            />

            {/* Foot: attach + state on the left, model / context / send on the right */}
            <div
              data-testid="composer-status-bar"
              className="flex items-center justify-between gap-1 px-1.5 pb-1.5 pt-0.5 min-h-[36px]"
            >
              {/* On a phone the foot is narrower than its contents. The status and
                  the send/stop buttons never give up space; the model label
                  truncates first, then the badges between them scroll sideways. */}
              <div className="flex items-center gap-1 shrink-0">
                {enableAttachments && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled}
                    aria-label="Add attachment"
                    className={cn(
                      TOUCH_TARGET_44,
                      footButton,
                      'text-composer-text-faint hover:text-composer-text hover:bg-composer-surface-elevated disabled:opacity-45 disabled:cursor-not-allowed',
                    )}
                  >
                    <Plus size={16} />
                  </button>
                )}
                {renderLeadingActions?.()}

                {showStatusBar && statusLabel && (
                  <div className="flex items-center gap-2 pl-1.5">
                    {isStatusSpinning && (
                      <Loader2 size={12} className="shrink-0 animate-spin text-composer-caution" />
                    )}
                    {/* On the narrowest phones Stop already says it is working, and the model's name needs the room. */}
                    <span className={cn('text-xs text-composer-text-secondary whitespace-nowrap', statusLabel === 'Working' && 'max-[359px]:sr-only')}>{statusLabel}</span>
                    {isSessionActive && !awaitingAnswer && !isTurnWaiting && hasSessionStartTime && (
                      <span className="hidden sm:inline text-xs tabular-nums text-composer-text-faint">{elapsedTime}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 min-w-0 shrink">
                {showStatusBar && (
                  // py-2/-my-2 keeps the badges' 44px tap areas inside the scroll clip.
                  <div
                    ref={badgesRef}
                    onScroll={(e) => measureBadges(e.currentTarget)}
                    data-testid="composer-status-badges"
                    className={cn(
                      'flex items-center gap-1 min-w-0 overflow-x-auto py-2 -my-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
                      badgesClipped && '[mask-image:linear-gradient(to_right,black_calc(100%-20px),transparent)]',
                    )}
                  >
                    {isModelSelectorEnabled ? (
                      <div className="relative flex min-w-[72px] shrink" ref={modelMenuRef} data-testid="model-selector">
                        <button
                          ref={modelTriggerRef}
                          type="button"
                          onClick={() => (isModelMenuOpen ? closeModelMenu(false) : setIsModelMenuOpen(true))}
                          className={cn(
                            'composer-model-badge',
                            footBadge,
                            'min-w-0 gap-1.5 cursor-pointer hover:bg-composer-surface-elevated hover:text-composer-text',
                            sessionModelFallback && 'text-amber-400',
                            isModelMenuOpen && 'bg-composer-surface-elevated text-composer-text',
                          )}
                          data-testid="session-model"
                          aria-haspopup="menu"
                          aria-expanded={isModelMenuOpen}
                          title={sessionModelFallback && sessionModel ? `Select model. Serving model differs from the session's configured model (${sessionModel})` : 'Select model'}
                        >
                          {effectiveModel?.icon && (
                            <span className="flex size-3.5 shrink-0 items-center justify-center" aria-hidden>{effectiveModel.icon}</span>
                          )}
                          <span
                            className="truncate"
                            data-model={selectedModel ?? undefined}
                            data-effort={selectedEffort ?? undefined}
                          >
                            {effectiveModel?.label ?? (effectiveModelId ? formatModelName(effectiveModelId) : 'Model')}
                            {badgeEffortLabel && (
                              <span className="ml-1.5 text-composer-text-faint">
                                {selectedEffort === 'persistent' ? (
                                  <>
                                    <span className="max-[380px]:sr-only">{badgeEffortLabel}</span>
                                    <span className="min-[380px]:hidden" aria-hidden>∞</span>
                                  </>
                                ) : badgeEffortLabel}
                              </span>
                            )}
                          </span>
                          {isModelMenuOpen
                            ? <ChevronUp size={12} className="shrink-0" />
                            : <ChevronDown size={12} className="shrink-0" />}
                        </button>
                      </div>
                    ) : sessionModel ? (
                      <div
                        className={cn(footBadge, 'min-w-[72px] shrink', sessionModelFallback && 'text-amber-400')}
                        data-testid="session-model"
                        title={sessionModelFallback ? `Serving model differs from the session's configured model (${sessionModel})` : sessionModel}
                      >
                        <span className="truncate" data-model={sessionModel}>{sessionModelLabel ?? formatModelName(sessionModel)}</span>
                      </div>
                    ) : null}
                    {/* Host-app status content, adjacent to the model badge. */}
                    {renderStatusExtra?.()}
                    {sessionUsage && (() => {
                      const tokens = sessionUsage.contextTokens ?? (sessionUsage.inputTokens + sessionUsage.cacheCreationInputTokens + sessionUsage.cacheReadInputTokens);
                      const tokenColor = tokens >= 500_000 ? 'text-composer-danger' : tokens >= 200_000 ? 'text-amber-400' : undefined;
                      return (
                        <div className={cn(footBadge, 'shrink-0', tokenColor)} data-testid="token-usage">
                          <span data-tokens={tokens}>{formatTokenCount(tokens)}<span className="hidden sm:inline"> tokens</span></span>
                        </div>
                      );
                    })()}
                    {queuedMessages.length > 0 && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => setQueueDialogOpen(true)}
                            className={cn(footBadge, 'shrink-0 cursor-pointer text-composer-caution hover:bg-composer-surface-elevated')}
                          >
                            Queued {queuedMessages.length}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          <p>Per-session message queue. These auto-send in order when the current run finishes.</p>
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                )}

                {/* Menu toggle */}
                {!isSessionActive && !isSessionConnected && showMenu && (
                  <button
                    key="menu"
                    type="button"
                    onClick={() => setIsMenuOpen(!isMenuOpen)}
                    title="Menu"
                    className={cn(
                      TOUCH_TARGET_44,
                      footButton,
                      'cursor-pointer',
                      isMenuOpen
                        ? 'bg-composer-surface-elevated text-composer-text'
                        : 'text-composer-text-faint hover:text-composer-text hover:bg-composer-surface-elevated',
                    )}
                  >
                    <ChevronUp size={16} />
                  </button>
                )}
                {renderActionsExtra?.()}
                {/* Send button — takes the accent only once there is something to send */}
                <button
                  key="send"
                  type="button"
                  data-testid="send-button"
                  // Emptiness belongs on the native attribute, not just
                  // aria-disabled: hosts style the idle state off :disabled,
                  // and an aria-only button stays focusable and clickable.
                  disabled={sendDisabled}
                  aria-disabled={sendDisabled}
                  onClick={handleSubmit}
                  aria-label="Send message"
                  className={cn(
                    TOUCH_TARGET_44,
                    footButton,
                    sendDisabled
                      ? 'text-composer-text-faint cursor-not-allowed'
                      : 'text-composer-active hover:bg-composer-active/15 cursor-pointer',
                  )}
                >
                  <Send size={16} />
                </button>
                {/* Stop: a tap stops; holding until the ring closes force-kills. */}
                {(isSessionActive || isStopRequested) && (
                  <StopButton key="stop" requested={Boolean(isStopRequested)} className={cn(TOUCH_TARGET_44, footButton)} onStop={onStop} onForce={onInterrupt} />
                )}
              </div>
            </div>

            {/* Queue dialog */}
            <Dialog open={queueDialogOpen} onOpenChange={setQueueDialogOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle className="text-sm font-medium text-composer-text">
                    Queued messages ({queuedMessages.length})
                  </DialogTitle>
                  <DialogDescription className="text-xs text-composer-text-secondary">
                    Per-session queue. These auto-send in order when the current run finishes.
                  </DialogDescription>
                </DialogHeader>

                <div className="max-h-[55vh] overflow-y-auto space-y-2 pr-1">
                  {queuedMessages.map((queuedMessage) => (
                    <div
                      key={queuedMessage.id}
                      className="rounded-md px-3 py-2 bg-composer-surface"
                    >
                      <p className="text-sm text-composer-text whitespace-pre-wrap break-words">
                        {queuedMessage.content}
                      </p>
                      <p className="text-xs text-composer-text-faint mt-1">
                        {queuedMessage.status === 'dispatching'
                          ? 'sending...'
                          : `queued ${new Date(queuedMessage.timestamp).toLocaleTimeString()}`}
                      </p>
                    </div>
                  ))}
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Model selector menu — rendered at the root wrapper so it escapes the
            main card's `overflow-hidden` clipping, mirroring the autocomplete
            dropdown's escape pattern. Anchors to the trigger position (top-right). */}
        {isModelSelectorEnabled && isModelMenuOpen && (
          <ModelMenu config={props.runtimeConfig ?? {}} anchorRef={modelMenuRef} onClose={closeModelMenu} />
        )}

        {/* Menu slot */}
        {showMenu && isMenuOpen && props.renderMenu?.({ onClose: () => setIsMenuOpen(false) })}

        {/* Autocomplete dropdown */}
        {(enableFileAutocomplete || onFetchCommands || searchEmoji) && (
          <AutocompleteDropdown
            suggestions={autocomplete.suggestions}
            onSelect={handleAutocompleteSelection}
            onClose={resetAutocomplete}
            isOpen={autocomplete.isActive && autocomplete.suggestions.length > 0}
            focusedIndex={autocomplete.focusedIndex}
            type={autocomplete.type}
            onFocusReturn={() => inputRef.current?.focus()}
          />
        )}
      </div>
    </TooltipProvider>
  );
});
