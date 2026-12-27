/**
 * Annotate mode: a clear layer over the page. Hovering frames the element
 * under the pointer; a click picks it, a drag picks a region. A note card opens
 * at once beside the spot (a bottom sheet on a phone) with the note, where a
 * fix goes, and Queue or Fix now; the close-up fills in when the screenshot is
 * done, and saving waits for it.
 */

import React, { type CSSProperties, type JSX, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from '@liggi/agent-ui-toolkit';
import '../shared/anchored.css';
import { Loader2, X } from 'lucide-react';
import type { AnnotationContext, AnnotationRect, AnnotationTarget } from '@/types/annotations';
import { Kbd } from '../shared/StateGlyph';
import { OUTLINED, PRIMARY } from '../Inbox/InboxActions';
import { OVERLAY_ATTR, elementAt, elementHint, readContext, rectOf } from './page-context';
import { cropFrame, type CaptureResult } from './capture';
import { useFixModel } from './fix-model';
import { LaunchModelPicker } from '../Composer/LaunchModelPicker';
import { useLocation } from 'react-router-dom';
import { useConversations } from '../../contexts/ConversationsContext';
import { conversationTitle } from '../CommandPalette/command-palette-search';
import { conversationIdFromPath } from './page-context';

/** A drag shorter than this is a click: a hand on a trackpad or a finger moves a few pixels when tapping. */
const DRAG_THRESHOLD = 6;
const CARD_WIDTH = 360;
const EDGE = 12;
const PHONE_MAX_WIDTH = 767;

export interface AnnotateSubmit {
  note: string;
  target: AnnotationTarget;
  context: AnnotationContext;
  capture: CaptureResult | null;
  fixNow: boolean;
  /** Post the note into this existing session instead of starting one. */
  sendTo?: string;
}

type Shot =
  | { status: 'taking' }
  | { status: 'done'; result: CaptureResult }
  | { status: 'failed'; error: string };

type Phase =
  | { kind: 'picking' }
  | { kind: 'noting'; rect: AnnotationRect; context: AnnotationContext; shot: Shot };

function isPhone(): boolean {
  return window.innerWidth <= PHONE_MAX_WIDTH;
}

/**
 * The outline round what is being picked, with a label naming it. The browser
 * holds the label on the frame and flips it where it would leave the screen
 * (anchored.css); `data-side` and the frame's x are for browsers that cannot.
 */
function Frame({ rect, label }: { rect: AnnotationRect; label?: string | null }): JSX.Element {
  return (
    <div
      className="annotate-frame pointer-events-none fixed rounded-[3px] border-[1.5px] border-accent bg-accent/[0.06]"
      style={{ left: rect.x - 1, top: rect.y - 1, width: rect.width + 2, height: rect.height + 2, '--annotate-frame-x': `${rect.x}px` } as CSSProperties}
    >
      {label && (
        <div
          className="annotate-frame__label truncate rounded-[5px] border border-line-2 bg-surface px-1.5 py-0.5 text-[11.5px] leading-4 text-fg-2"
          data-side={rect.y > 24 ? 'top' : 'bottom'}
        >
          {label}
        </div>
      )}
    </div>
  );
}

/** A target in words: Lattice's own code, or the project folder the screen showed. */
function targetTitle(target: AnnotationTarget): string {
  return target.kind === 'lattice' ? "Lattice's own code" : `This session's project, ${target.label}`;
}

/** How many sessions the "already running" list offers: the screen's own first, then the most recently used. */
const SESSION_LIMIT = 12;

interface SessionChoice { id: string; title: string; workingDirectory: string; here: boolean }

/** Active sessions to send a note into, the one on screen first, then by last use. */
function useSessionChoices(): SessionChoice[] {
  const { conversations } = useConversations();
  const { pathname } = useLocation();
  return useMemo(() => {
    const here = conversationIdFromPath(pathname);
    const used = (at?: string, fallback?: string) => new Date(at ?? fallback ?? 0).getTime() || 0;
    return conversations
      .filter((c) => !c.archived && c.conversationId.startsWith('conv-'))
      .sort((a, b) => Number(b.conversationId === here) - Number(a.conversationId === here)
        || used(b.lastActivityAt, b.updatedAt) - used(a.lastActivityAt, a.updatedAt))
      .slice(0, SESSION_LIMIT)
      .map((c) => ({ id: c.conversationId, title: conversationTitle(c), workingDirectory: c.workingDirectory, here: c.conversationId === here }));
  }, [conversations, pathname]);
}

/** Where the note card sits: beside the spot on the side with room, never off screen. */
function cardPosition(rect: AnnotationRect, cardHeight: number): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampTop = (top: number) => Math.max(EDGE, Math.min(top, vh - cardHeight - EDGE));
  const clampLeft = (left: number) => Math.max(EDGE, Math.min(left, vw - CARD_WIDTH - EDGE));
  if (rect.x + rect.width + 16 + CARD_WIDTH <= vw - EDGE) return { left: rect.x + rect.width + 16, top: clampTop(rect.y) };
  if (rect.x - 16 - CARD_WIDTH >= EDGE) return { left: rect.x - 16 - CARD_WIDTH, top: clampTop(rect.y) };
  if (rect.y + rect.height + 16 + cardHeight <= vh - EDGE) return { left: clampLeft(rect.x), top: rect.y + rect.height + 16 };
  if (rect.y - 16 - cardHeight >= EDGE) return { left: clampLeft(rect.x), top: rect.y - 16 - cardHeight };
  return { left: clampLeft(vw - CARD_WIDTH - EDGE), top: clampTop(vh - cardHeight - EDGE) };
}

function NoteCard({ phase, targets, onSubmit, onRetry, onCancel, onModelMenu }: {
  phase: Extract<Phase, { kind: 'noting' }>;
  targets: AnnotationTarget[];
  onSubmit: (input: Omit<AnnotateSubmit, 'context' | 'capture'>) => Promise<void>;
  onRetry: () => void;
  onCancel: () => void;
  onModelMenu: (open: boolean) => void;
}): JSX.Element {
  const fixModel = useFixModel();
  const [note, setNote] = useState('');
  const [targetAt, setTargetAt] = useState(0);
  const sessions = useSessionChoices();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [saving, setSaving] = useState<'queue' | 'fix' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const phone = isPhone();
  // One past the folder targets is "a session already running".
  const toSession = targetAt === targets.length;
  const session = toSession ? sessions.find((c) => c.id === sessionId) ?? sessions[0] ?? null : null;
  const target: AnnotationTarget | null = toSession
    ? session && { kind: 'project', workingDirectory: session.workingDirectory, label: session.workingDirectory.split('/').filter(Boolean).pop() ?? session.workingDirectory }
    : targets[targetAt] ?? null;

  // Re-placed whenever the card's height changes (the close-up loading, a long note growing the field), so it never runs off screen.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (phone || !card) return;
    const place = () => setPosition(cardPosition(phase.rect, card.offsetHeight));
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    return () => observer.disconnect();
  }, [phase.rect, phone]);

  const submit = async (fixNow: boolean) => {
    if (!note.trim() || !target || saving) return;
    setSaving(fixNow ? 'fix' : 'queue');
    setError(null);
    try {
      await onSubmit({ note: note.trim(), target, fixNow: fixNow || toSession, ...(session ? { sendTo: session.id } : {}) });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(null);
    }
  };

  const body = (
    <>
      {phase.shot.status === 'done' ? (
        <img
          src={phase.shot.result.cropPng}
          alt="What was captured"
          style={{ width: cropFrame(phase.rect, phase.context.viewport).width }}
          className="mx-auto h-auto max-h-[150px] max-w-full rounded-md border border-line bg-bg object-contain"
          data-testid="annotation-crop-preview"
        />
      ) : phase.shot.status === 'failed' ? (
        <div className="flex items-start justify-between gap-3" data-testid="annotation-capture-failed">
          <p className="text-[12.5px] leading-[1.5] text-rose-300">The screenshot failed: {phase.shot.error}. The note still saves with the page details.</p>
          <button type="button" className={OUTLINED} onClick={onRetry} data-testid="annotation-capture-retry">Retry</button>
        </div>
      ) : (
        <div className="flex h-[72px] items-center justify-center gap-2 rounded-md border border-line bg-bg text-[12.5px] text-fg-3" data-testid="annotation-capture-taking">
          <Loader2 size={13} className="animate-spin" />
          Taking the screenshot
        </div>
      )}
      <textarea
        autoFocus
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
          // Grows with a long note up to about ten lines, then scrolls; the caret stays in view.
          event.target.style.height = 'auto';
          event.target.style.height = `${Math.min(event.target.scrollHeight + 2, 240)}px`;
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void submit(toSession || event.metaKey || event.ctrlKey);
          }
        }}
        placeholder="What should change?"
        rows={3}
        className="w-full resize-none rounded-md border border-line bg-bg px-3 py-2 text-[13.5px] leading-[1.5] text-fg placeholder:text-fg-3 focus:border-line-2 focus:outline-none"
        data-testid="annotation-note-input"
      />
      {(targets.length > 1 || sessions.length > 0) && (
        <fieldset className="flex flex-col gap-1.5 text-[12.5px]">
          <legend className="pb-1.5 text-fg-3">Fix in</legend>
          {targets.map((option, index) => (
            <label
              key={option.workingDirectory}
              className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-1.5 ${index === targetAt ? 'border-line-2 bg-surface-2' : 'border-transparent hover:bg-white/[0.035]'}`}
            >
              <input
                type="radio"
                name="annotation-target"
                checked={index === targetAt}
                onChange={() => setTargetAt(index)}
                className="mt-[3px] accent-[var(--color-accent)]"
              />
              <span className="flex min-w-0 flex-col">
                <span className={index === targetAt ? 'text-fg' : 'text-fg-2'}>{targetTitle(option)}</span>
                <span className="break-all font-mono text-[11px] leading-[1.45] text-fg-3">{option.workingDirectory}</span>
              </span>
            </label>
          ))}
          {sessions.length > 0 && (
            <div className={`flex flex-col rounded-md border ${toSession ? 'border-line-2 bg-surface-2' : 'border-transparent hover:bg-white/[0.035]'}`}>
              <label className="flex cursor-pointer items-start gap-2.5 px-2.5 py-1.5">
                <input
                  type="radio"
                  name="annotation-target"
                  checked={toSession}
                  onChange={() => setTargetAt(targets.length)}
                  className="mt-[3px] accent-[var(--color-accent)]"
                  data-testid="annotation-target-session"
                />
                <span className={toSession ? 'text-fg' : 'text-fg-2'}>A session already running</span>
              </label>
              {toSession && (
                <div role="listbox" aria-label="Session to send the note to" className="mx-1.5 mb-1.5 flex max-h-[168px] flex-col overflow-y-auto border-t border-line pt-1" data-testid="annotation-session-list">
                  {sessions.map((choice) => {
                    const on = choice.id === session?.id;
                    return (
                      <button
                        key={choice.id}
                        type="button"
                        role="option"
                        aria-selected={on}
                        onClick={() => setSessionId(choice.id)}
                        className={`flex items-baseline gap-2 rounded-[5px] px-2 py-1 text-left cursor-pointer ${on ? 'bg-accent/15 text-fg' : 'text-fg-2 hover:bg-white/[0.05] hover:text-fg'}`}
                      >
                        <span className="min-w-0 flex-1 break-words">{choice.title}</span>
                        {choice.here && <span className="shrink-0 text-[11px] text-fg-3">On screen</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </fieldset>
      )}
      {!target && <p className="text-[12.5px] text-rose-300">There is nowhere to send a fix: Lattice is not running from a source checkout and this screen shows no project</p>}
      {error && <p className="text-[12.5px] leading-[1.5] text-rose-300">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {/* The model Fix now starts on; Queue leaves the choice for later. A running session keeps its own model. */}
        <div className={`-ml-2 mr-auto min-w-0 ${toSession ? 'hidden' : 'flex'}`}>
          <LaunchModelPicker
            value={fixModel.choice}
            options={fixModel.options}
            onChange={fixModel.setChoice}
            onOpenChange={onModelMenu}
            label="Model for the fix"
            testId="annotation-fix-model"
          />
        </div>
        {toSession ? (
          <button type="button" className={PRIMARY} disabled={!note.trim() || !target || saving !== null} onClick={() => void submit(true)} data-testid="annotation-send">
            {saving === 'fix' && <Loader2 size={13} className="animate-spin" />}
            Send
          </button>
        ) : (<>
        <button type="button" className={OUTLINED} disabled={!note.trim() || !target || saving !== null} onClick={() => void submit(true)} data-testid="annotation-fix-now">
          {saving === 'fix' && <Loader2 size={13} className="animate-spin" />}
          Fix now
        </button>
        <button type="button" className={PRIMARY} disabled={!note.trim() || !target || saving !== null} onClick={() => void submit(false)} data-testid="annotation-queue">
          {saving === 'queue' && <Loader2 size={13} className="animate-spin" />}
          Queue
        </button>
        </>)}
      </div>
    </>
  );

  if (phone) return <NoteSheet onCancel={onCancel}>{body}</NoteSheet>;
  return (
    <div
      ref={cardRef}
      className="fixed z-[1] flex flex-col gap-3 rounded-[12px] border border-line-2 bg-surface p-3.5 shadow-[0_18px_40px_-16px_rgba(0,0,0,0.9)]"
      style={{ width: CARD_WIDTH, left: position?.left ?? -9999, top: position?.top ?? 0 }}
      data-testid="annotation-note-card"
    >
      {body}
    </div>
  );
}

/**
 * The note card on a phone: a sheet along the bottom. Its handle and title bar
 * drag it: down past 40% of its height, or with a flick, cancels the note.
 */
function NoteSheet({ onCancel, children }: { onCancel: () => void; children: React.ReactNode }): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const handle = useRef<HTMLDivElement | null>(null);
  const { close } = useSheet({ root, sheet, handle, onClose: onCancel });
  return (
    <div ref={root} className="tac-sheet-root fixed inset-x-0 bottom-0 z-[1]">
      <div ref={sheet} className="tac-sheet tac-sheet-fill relative flex max-h-[85vh] flex-col rounded-t-[16px] border-t border-line-2 bg-surface shadow-[0_-18px_40px_-20px_rgba(0,0,0,0.9)]" data-testid="annotation-note-card">
        <div ref={handle} className="tac-sheet-handle shrink-0 px-4 pt-2">
          <div className="mx-auto h-1 w-9 rounded-full bg-line-2" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-medium text-fg">Note</span>
            <button type="button" onClick={close} aria-label="Cancel" className="flex h-9 w-9 items-center justify-center rounded-md text-fg-3 hover:text-fg cursor-pointer"><X size={18} /></button>
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-1">
          {children}
        </div>
      </div>
    </div>
  );
}

export function AnnotateOverlay({ targets, capture, onSubmit, onClose, onShowAll }: {
  targets: AnnotationTarget[];
  capture: (rect: AnnotationRect) => Promise<CaptureResult>;
  onSubmit: (input: AnnotateSubmit) => Promise<void>;
  onClose: () => void;
  /** Opens the list of every annotation made. */
  onShowAll: () => void;
}): JSX.Element {
  const [phase, setPhase] = useState<Phase>({ kind: 'picking' });
  const [hover, setHover] = useState<{ rect: AnnotationRect; label: string } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; rect: AnnotationRect | null } | null>(null);
  const phone = useMemo(isPhone, []);
  // The screenshot for the current pick; saving waits on it. A retry replaces it, and a result from an earlier try is dropped.
  const shotRef = useRef<Promise<CaptureResult | null>>(Promise.resolve(null));
  const tryRef = useRef(0);
  // While the model menu is open, Escape and a press outside it close the menu, not the note.
  const modelMenuOpen = useRef(false);
  const setModelMenuOpen = useCallback((open: boolean) => { modelMenuOpen.current = open; }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !modelMenuOpen.current) { event.preventDefault(); event.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const shoot = useCallback((rect: AnnotationRect, context: AnnotationContext) => {
    const attempt = ++tryRef.current;
    const settle = (shot: Shot) => {
      if (attempt === tryRef.current) setPhase({ kind: 'noting', rect, context, shot });
    };
    settle({ status: 'taking' });
    shotRef.current = capture(rect).then(
      (result) => { settle({ status: 'done', result }); return result; },
      (err: unknown) => { settle({ status: 'failed', error: err instanceof Error ? err.message : String(err) }); return null; },
    );
  }, [capture]);

  const pick = useCallback((el: Element | null, rect: AnnotationRect, mode: 'element' | 'region') => {
    setHover(null);
    shoot(rect, readContext({ el, rect, mode }));
  }, [shoot]);

  const onPointerMove = (event: ReactPointerEvent) => {
    if (phase.kind !== 'picking') return;
    if (drag) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (drag.rect || Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        setDrag({ ...drag, rect: {
          x: Math.min(drag.x, event.clientX),
          y: Math.min(drag.y, event.clientY),
          width: Math.abs(dx),
          height: Math.abs(dy),
        } });
      }
      return;
    }
    const el = elementAt(event.clientX, event.clientY);
    setHover(el ? { rect: rectOf(el), label: elementHint(el) } : null);
  };

  const onPointerDown = (event: ReactPointerEvent) => {
    if (phase.kind !== 'picking' || event.button !== 0) return;
    event.preventDefault();
    (event.target as Element).setPointerCapture?.(event.pointerId);
    setDrag({ x: event.clientX, y: event.clientY, rect: null });
  };

  const onPointerUp = (event: ReactPointerEvent) => {
    if (phase.kind !== 'picking' || !drag) return;
    const region = drag.rect;
    setDrag(null);
    if (region && region.width > DRAG_THRESHOLD && region.height > DRAG_THRESHOLD) {
      pick(null, { ...region, x: Math.round(region.x), y: Math.round(region.y), width: Math.round(region.width), height: Math.round(region.height) }, 'region');
      return;
    }
    const el = elementAt(event.clientX, event.clientY);
    if (el) pick(el, rectOf(el), 'element');
  };

  const shown = phase.kind === 'picking' ? (drag?.rect ?? hover?.rect ?? null) : phase.rect;
  const label = phase.kind === 'picking' && !drag?.rect ? hover?.label ?? null : null;

  return createPortal(
    <div {...{ [OVERLAY_ATTR]: '' }} className="fixed inset-0 z-[300]" data-testid="annotate-overlay">
      {phase.kind === 'picking' && (
        <div
          className="absolute inset-0 cursor-crosshair touch-none"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerLeave={() => { if (!drag) setHover(null); }}
        />
      )}
      {phase.kind === 'noting' && <div className="absolute inset-0" onPointerDown={phone ? undefined : () => { if (!modelMenuOpen.current) onClose(); }} />}
      {shown && <Frame rect={shown} label={label} />}
      {phase.kind === 'picking' && (
        // Under the header, so the composer and its controls at the bottom stay visible and pickable.
        <div className="pointer-events-none fixed inset-x-0 top-[62px] flex justify-center px-3">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-line-2 bg-surface py-1.5 pl-4 pr-1.5 text-[13px] text-fg-2 shadow-[0_12px_30px_-14px_rgba(0,0,0,0.9)]" data-testid="annotate-bar">
            <span>{phone ? 'Tap an element or drag a region' : 'Click an element or drag a region'}</span>
            <button type="button" onClick={onShowAll} data-testid="annotate-show-all" className="-mr-3 rounded-full px-3 py-1 text-fg-2 hover:bg-surface-2 hover:text-fg cursor-pointer">All annotations</button>
            <button type="button" onClick={onClose} className="flex items-center gap-2 rounded-full px-3 py-1 text-fg-2 hover:bg-surface-2 hover:text-fg cursor-pointer">
              <span className="hidden md:inline-flex"><Kbd>Esc</Kbd></span>
              Cancel
            </button>
          </div>
        </div>
      )}
      {phase.kind === 'noting' && (
        <NoteCard
          phase={phase}
          targets={targets}
          onCancel={onClose}
          onModelMenu={setModelMenuOpen}
          onRetry={() => shoot(phase.rect, phase.context)}
          onSubmit={async (input) => onSubmit({ ...input, context: phase.context, capture: await shotRef.current })}
        />
      )}
    </div>,
    document.body,
  );
}
