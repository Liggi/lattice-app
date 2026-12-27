/**
 * What one Inbox item says and what can be done about it, inside its card
 * on the detail pane (desktop) or the full-width detail (phone): cold-read context
 * bullets, an optional inline artifact (editable draft message, aligned
 * comparison table, text or visual previews), unified option/recommendation
 * cards with one-click acceptance, a quiet consequence line when unanswered,
 * and consistent escape hatches. An answer is held for a few seconds before
 * it goes (`held-replies.ts`), so each one shows with Undo until the feed
 * drops the item.
 */

import { type CSSProperties, type JSX, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Clock3, CornerDownLeft, ExternalLink, Pencil, X } from 'lucide-react';
import type { InboxArtifact, InboxItem } from '@/types/inbox-feed';
import { StateGlyph } from '../shared/StateGlyph';
import { holdReply, threadAction, undoReply } from '../InsightsPanel/YourCalls';
import { api } from '../../services/api';
import { contextSegments, pluginNotesMessage, prRef } from './inbox-view';
import { ImageViewer, type ViewerImage } from '../MessageList/ImageViewer';
import { ImageNotesContext, type ImageNotesApi } from '../MessageList/image-notes-context';
import { BoxThumb } from '../MessageAnnotations/AnnotationStatusBadge';
import { formatAnnotatedMessage, type PendingAnnotation } from '../../utils/annotations-format';
import { onDraftRestored, readDraft, requestMark, writeDraft } from './inbox-drafts';

/** What happened to an item the user acted on, until the feed catches up. */
export type InboxOutcome =
  | { state: 'held'; label: string; undo: (() => Promise<void>) | null; mark?: string }
  | { state: 'error'; message: string };

/** Runs an action and records its outcome; `perform` returns how to take it back, or null. Resolves false when it failed. */
export type RunAction = (item: InboxItem, label: string, perform: () => Promise<(() => Promise<void>) | null>) => Promise<boolean>;

async function retryRun(conversationId: string): Promise<null> {
  const response = await fetch(`/api/conv/${encodeURIComponent(conversationId)}/retry`, { method: 'POST' });
  if (!response.ok) {
    const parsed = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  }
  return null;
}

async function dismissAlert(itemId: string): Promise<() => Promise<void>> {
  const response = await fetch(`/api/inbox/dismiss`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: itemId }),
  });
  if (!response.ok) {
    const parsed = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  }
  return async () => {
    await fetch(`/api/inbox/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: itemId }),
    });
  };
}

/**
 * Asks an outside source to put its item away. It cannot be undone from
 * Lattice: the item returns when the source next asks.
 */
export async function dismissPluginItem(itemId: string): Promise<null> {
  const response = await fetch(`/api/inbox/dismiss`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: itemId }),
  });
  const parsed = await response.json().catch(() => null) as { error?: string; dismissed?: boolean } | null;
  if (!response.ok) throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  if (parsed?.dismissed === false) throw new Error('This source cannot hide its items from Lattice');
  return null;
}

export async function runPluginOption(pluginId: string, itemId: string, optionId: string, note?: string): Promise<null> {
  const response = await fetch(`/api/inbox/plugin-action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(note === undefined ? { pluginId, itemId, optionId } : { pluginId, itemId, optionId, note }),
  });
  if (!response.ok) {
    const parsed = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  }
  return null;
}

/** The action the Enter key takes on a selected item, or null when it has none worth taking blind. */
export function primaryAction(item: InboxItem, run: RunAction, open: (item: InboxItem) => void): (() => void) | null {
  const action = item.action;
  if (action?.kind === 'decision') {
    const recommended = action.options.find((option) => option.recommended);
    return recommended ? () => void run(item, recommended.label, answerDecision(item, action.decisionId, recommended.label)) : null;
  }
  if (action?.kind === 'plugin') {
    const groups = questionGroups(action.options);
    if (groups) {
      const picks = groups.map((g) => g.options.find((option) => option.recommended));
      if (!picks.every(Boolean)) return null;
      const chosen = picks as PluginOption[];
      return () => void run(item, answersLabel(groups, chosen), () => runPluginOption(action.pluginId, action.itemId, chosen.map((o) => o.id).join(',')));
    }
    const recommended = action.options.find((option) => option.recommended);
    return recommended ? () => void run(item, recommended.label, () => runPluginOption(action.pluginId, action.itemId, recommended.id)) : null;
  }
  if (action?.kind === 'retry') return () => void run(item, 'Retrying', () => retryRun(item.conversationId));
  return () => open(item);
}

function answerDecision(item: InboxItem, decisionId: string, text: string, kind: 'answer' | 'dismiss' = 'answer') {
  return async (): Promise<() => Promise<void>> => {
    const held = await holdReply(item.conversationId, { kind, decision: decisionId }, text);
    return () => undoReply(item.conversationId, held.id);
  };
}

function putAway(item: InboxItem, seq: number, word: 'park') {
  return async (): Promise<() => Promise<void>> => {
    await threadAction(item.conversationId, seq, word);
    return () => threadAction(item.conversationId, seq, 'restore');
  };
}

/**
 * What swiping an item's row takes, by direction: Park to the right, Dismiss
 * to the left. Only actions the card's own Park and Dismiss take, and only
 * ones with an Undo: an outside source's item cannot be brought back from
 * Lattice, so its row has no swipe and its Dismiss stays a deliberate tap on
 * the card.
 */
export function swipeActions(item: InboxItem, run: RunAction): { park?: () => Promise<boolean>; dismiss?: () => Promise<boolean> } {
  const action = item.action;
  if (item.working || action?.kind === 'plugin') return {};
  if (action?.kind === 'decision') {
    return {
      park: action.canPark && action.threadSeq !== undefined
        ? () => run(item, 'Parked', putAway(item, action.threadSeq!, 'park'))
        : undefined,
      dismiss: () => run(item, 'Dismissed', answerDecision(item, action.decisionId, '', 'dismiss')),
    };
  }
  return { dismiss: () => run(item, 'Dismissed', () => dismissAlert(item.id)) };
}

/** The steering message an "Ask project to…" button sends to the project. */
export function nudgeText(item: InboxItem): string | null {
  if (item.kind === 'failing-pr') {
    const ref = prRef(item);
    const checks = ref?.failedChecks.length ? ` (${ref.failedChecks.join(', ')})` : '';
    const which = ref ? `PR #${ref.number} in ${ref.repo}` : 'A pull request';
    return `${which}, "${item.title}", has failing checks${checks}. Please find out what failed and fix it.`;
  }
  return null;
}

/** Where the item's own conversation opens, and what to call it. */
export function openTarget(item: InboxItem): { to: string; label: string } {
  const to = item.href?.startsWith('/') ? item.href : `/c/${item.conversationId}`;
  if (item.kind === 'plugin') return { to, label: 'Open' };
  return { to, label: item.kind === 'failed-run' ? 'Open session' : 'Open project' };
}

/** Calm dark-mode primary action button — restrained enough not to shout over the context above it. */
export const PRIMARY = 'flex shrink-0 whitespace-nowrap h-9 md:h-8 items-center gap-1.5 rounded-lg border border-line-2 bg-surface-2 px-3.5 text-[13.5px] font-medium text-fg hover:bg-white/[0.12] disabled:opacity-50 cursor-pointer';
export const OUTLINED = 'flex shrink-0 whitespace-nowrap h-9 md:h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13.5px] text-fg-2 hover:border-line-2 hover:text-fg hover:bg-surface/60 disabled:opacity-60 cursor-pointer';
export const QUIET = 'flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] text-fg-3 hover:text-fg-2 disabled:opacity-50 cursor-pointer';
const LINK_AS_BUTTON = { color: 'var(--color-fg)', textDecoration: 'none' } as const;
const ENTER = <CornerDownLeft size={13} className="hidden md:block opacity-50" aria-hidden="true" />;

function Answered({ outcome, onUndo }: { outcome: Extract<InboxOutcome, { state: 'held' }>; onUndo: () => void }): JSX.Element {
  return (
    <span className="flex items-center gap-3 text-[13.5px]" data-testid="inbox-outcome">
      <span className="flex min-w-0 items-center gap-1.5 text-fg/90">
        <StateGlyph kind="done" size={14} className="shrink-0 text-fg-2" />
        <span className="whitespace-pre-line break-words">{outcome.label}</span>
      </span>
      {outcome.undo && <button type="button" onClick={onUndo} className="shrink-0 text-fg-3 hover:text-fg cursor-pointer">Undo</button>}
    </span>
  );
}

/** A context line as text, its markdown web links shown as links that open in a new tab. */
function ContextLine({ line }: { line: string }): JSX.Element {
  return (
    <>
      {contextSegments(line).map((seg, idx) => ('href' in seg
        ? <a key={idx} href={seg.href} target="_blank" rel="noopener noreferrer" className="break-words">{seg.text}</a>
        : <span key={idx}>{seg.text}</span>))}
    </>
  );
}

/** Cold-read context bullets (preferred) or legacy detail paragraph. */
export function ContextBlock({ bullets, fallback }: { bullets?: string[]; fallback?: string | null }): JSX.Element | null {
  const clean = (bullets ?? []).map((b) => b.trim()).filter(Boolean);
  if (clean.length > 0) {
    return (
      <ul
        data-testid="inbox-context"
        className="list-disc space-y-1.5 pl-4 text-[14px] leading-[1.55] text-fg-2 marker:text-fg-3/60 break-words"
      >
        {clean.map((line, idx) => (
          <li key={idx} className="pl-0.5"><ContextLine line={line} /></li>
        ))}
      </ul>
    );
  }
  const text = fallback?.trim();
  if (!text) return null;
  return (
    <p className="whitespace-pre-wrap text-[14px] leading-[1.55] text-fg-2 break-words" data-testid="inbox-context">
      <ContextLine line={text} />
    </p>
  );
}

/** Compact aligned metric deltas so numbers never get buried in prose bullets. */
export function MetricsBlock({ metrics }: { metrics?: InboxItem['metrics'] }): JSX.Element | null {
  if (!metrics || metrics.length === 0) return null;
  return (
    <dl className="flex flex-col gap-1 text-[13px] tabular-nums" data-testid="inbox-metrics">
      {metrics.map((row) => {
        const tone = row.tone === 'worse'
          ? 'text-rose-400'
          : row.tone === 'better'
            ? 'text-emerald-400'
            : 'text-fg-3';
        return (
          <div key={row.label} className="flex items-baseline justify-between gap-4 border-b border-line/40 py-1 last:border-b-0">
            <dt className="min-w-0 truncate text-fg-2">{row.label}</dt>
            <dd className={`shrink-0 font-mono text-[12.5px] ${tone}`}>{row.value}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/**
 * Inline draft, comparison table, text snippet or visual preview so the user
 * never has to jump to chat to see what they are judging. Soft surface without
 * heavy nested divider bars; outgoing drafts support inline editing.
 */
export function ArtifactBlock({
  artifact,
  draftValue,
  onDraftChange,
  noteScope,
  inRow,
}: {
  artifact: InboxArtifact;
  draftValue?: string;
  onDraftChange?: (next: string) => void;
  /** Where notes drawn on its screenshots go: the card's id, when its reply box can carry them. */
  noteScope?: string;
  /** Keep several pictures in one row on a wide screen too, where the card has little height to spare. */
  inRow?: boolean;
}): JSX.Element {
  const [editing, setEditing] = useState(false);

  const bodyText = draftValue ?? artifact.body ?? '';
  const canEdit = Boolean(artifact.editable && onDraftChange);
  // Screenshots alone sit straight on the card: each already has its own frame.
  const imagesOnly = artifact.body === undefined && !artifact.table;

  return (
    <>
      <div className={imagesOnly ? '' : 'rounded-lg bg-surface/65 px-3.5 py-3'} data-testid="inbox-artifact">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="text-[12.5px] font-medium text-fg-2">{artifact.label}</span>
            {artifact.meta && <span className="min-w-0 break-words text-[12px] text-fg-3">{artifact.meta}</span>}
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-fg-3 hover:text-fg cursor-pointer"
            >
              <Pencil size={11} aria-hidden="true" />
              <span>{editing ? 'Done' : 'Edit'}</span>
            </button>
          )}
        </div>

        {artifact.body !== undefined && (
          editing && canEdit ? (
            <textarea
              rows={4}
              value={bodyText}
              onChange={(e) => onDraftChange?.(e.target.value)}
              aria-label={`Edit ${artifact.label}`}
              className="field-sizing-content min-h-[6.5rem] max-h-[60vh] w-full resize-y rounded-md border border-line-2 bg-bg/70 px-3 py-2 text-[13.5px] leading-[1.6] text-fg outline-none focus:border-fg-3"
            />
          ) : (
            <div className="text-[13.5px] leading-[1.6] text-fg whitespace-pre-wrap break-words">
              {bodyText}
            </div>
          )
        )}

        {artifact.table && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className="border-b border-line/70 text-[12px] text-fg-3">
                  <th className="py-1.5 pr-4 text-left font-normal">Option</th>
                  {artifact.table.columns.map((col) => (
                    <th key={col} className="py-1.5 pl-4 text-right font-normal whitespace-nowrap">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {artifact.table.rows.map((row, idx) => (
                  <tr key={row.label} className={idx > 0 ? 'border-t border-line/40' : undefined}>
                    <td className="py-2 pr-4 text-left font-medium text-fg whitespace-nowrap">{row.label}</td>
                    {row.values.map((val, j) => (
                      <td key={j} className="py-2 pl-4 text-right text-fg-2 whitespace-nowrap">{val}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {artifact.images && artifact.images.length > 0 && (
          <ArtifactImages images={artifact.images} label={artifact.label} noteScope={noteScope} inRow={inRow} />
        )}
      </div>
    </>
  );
}

/**
 * A card's screenshots. One is shown whole. Several are, on a phone, a row at
 * a shared height that scrolls sideways with the next one peeking in; wider,
 * a grid of same-size frames, three side by side, so captions line up. A
 * tall phone shot shows its top in either. `inRow` keeps the row, taller, on a
 * wide screen. Any of them opens the full-screen
 * viewer at that image, paging through the rest.
 */
function ArtifactImages({ images, label, noteScope, inRow }: { images: NonNullable<InboxArtifact['images']>; label: string; noteScope?: string; inRow?: boolean }): JSX.Element {
  const [open, setOpen] = useState<number | null>(null);
  const strip = usePhoneStrip(images.length);
  const items: ViewerImage[] = images.map((img) => ({ src: img.src, alt: img.caption ?? label }));
  const count = images.length;
  const single = count === 1;
  const three = count === 3;
  const row = single ? 'pt-0.5'
    : `flex snap-x snap-mandatory gap-3 overflow-x-auto pt-0.5 pb-1 [mask-image:var(--strip-mask)] ${inRow ? '' : `sm:grid sm:overflow-visible sm:pb-0 sm:[mask-image:none] ${three ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}`;
  const figure = single ? '' : 'w-max max-w-[80%] shrink-0 snap-start last:snap-end' + (inRow ? '' : ' sm:w-auto sm:max-w-none sm:shrink');
  const frame = single ? 'w-full' : `h-40 min-w-[7.5rem] ${inRow ? 'sm:h-52' : 'sm:h-auto sm:w-full sm:min-w-0'}`;
  const picture = single ? 'max-h-72 w-full object-contain'
    : `h-full w-auto min-w-full object-cover object-top ${inRow ? '' : 'sm:aspect-[16/10] sm:h-auto sm:min-w-0 sm:w-full'}`;
  return (
    <>
      <div
        ref={single ? undefined : strip.ref}
        onScroll={single ? undefined : strip.measure}
        data-testid="inbox-artifact-images"
        className={row}
        style={single ? undefined : { scrollbarWidth: 'none', ...strip.mask }}
      >
        {images.map((img, i) => (
          <figure key={`${i}-${img.src}`} data-strip-slide className={`m-0 flex flex-col gap-1.5 ${figure}`}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={`Open ${img.caption ?? label}${single ? '' : ` (${i + 1} of ${count})`}`}
              className={`block overflow-hidden rounded-md border border-line/70 bg-bg transition-colors hover:border-line-2 cursor-zoom-in ${frame}`}
            >
              <img src={img.src} alt={img.caption ?? label} draggable={false} onLoad={single ? undefined : strip.measure} className={`block ${picture}`} />
            </button>
            {img.caption && (
              // Only as wide as its image, so a caption never stretches a narrow phone shot.
              // A slide's caption shows once the slide is mostly in view, so a peeking one never shows half a phrase.
              <figcaption
                className={`break-words text-[12px] leading-snug text-fg-3 transition-opacity ${single ? '' : `w-0 min-w-full ${inRow ? '' : 'sm:opacity-100'} ${strip.shown.has(i) ? '' : 'opacity-0'}`}`}
              >
                {img.caption}
              </figcaption>
            )}
          </figure>
        ))}
      </div>
      {open !== null && <ImageViewer items={items} start={open} messageId={noteScope} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * The phone strip's scroll state: which slides are mostly in view, and a
 * fade on each edge that has more slides past it. A wider screen shows the
 * strip as a grid, where every slide counts as shown.
 */
function usePhoneStrip(count: number): { ref: RefObject<HTMLDivElement | null>; measure: () => void; shown: Set<number>; mask: CSSProperties } {
  const ref = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<{ shown: Set<number>; left: boolean; right: boolean }>(
    () => ({ shown: new Set(Array.from({ length: count }, (_, i) => i).slice(0, 1)), left: false, right: count > 1 }),
  );
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const view = el.getBoundingClientRect();
    const shown = new Set<number>();
    el.querySelectorAll<HTMLElement>('[data-strip-slide]').forEach((slide, i) => {
      const box = slide.getBoundingClientRect();
      const inView = Math.min(box.right, view.right) - Math.max(box.left, view.left);
      if (box.width > 0 && inView >= box.width * 0.9) shown.add(i);
    });
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setState((was) => (
      was.left === left && was.right === right && was.shown.size === shown.size && [...shown].every((i) => was.shown.has(i))
        ? was : { shown, left, right }
    ));
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, count]);
  const fade = `linear-gradient(to right, ${state.left ? 'transparent, #000 2.5rem' : '#000'}, ${state.right ? '#000 calc(100% - 2.5rem), transparent' : '#000'})`;
  return { ref, measure, shown: state.shown, mask: { '--strip-mask': fade } as CSSProperties };
}

/** Quiet unboxed footer for consequence-if-unanswered (only when a real timer or side-effect exists) plus escape hatches. */
function StakesFooter({
  ifUnanswered,
  controls,
}: {
  ifUnanswered?: string | null;
  controls?: JSX.Element | null;
}): JSX.Element | null {
  if (!ifUnanswered && !controls) return null;
  return (
    <div className="flex flex-col gap-2.5 border-t border-line/60 pt-3.5" data-testid="inbox-stakes">
      {ifUnanswered && (
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[12.5px] leading-[1.5]">
          <span className="shrink-0 text-fg-3">If unanswered</span>
          <span className="text-fg-2 break-words">{ifUnanswered}</span>
        </div>
      )}
      {controls && <div className="-ml-2 flex flex-wrap items-center gap-1">{controls}</div>}
    </div>
  );
}

/** A failure in rose, a stall in amber: left-aligned to the shared edge with the heading and context. */
function Status({ item }: { item: InboxItem }): JSX.Element | null {
  if (item.kind === 'failing-pr') {
    const checks = prRef(item)?.failedChecks ?? [];
    return (
      <div data-testid="inbox-status">
        <div className="flex items-center gap-2 text-[14px] text-rose-400"><StateGlyph kind="failed" size={14} />{item.reason}</div>
        {checks.length > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 pt-2" aria-label="Failed checks">
            {checks.map((name) => (
              <li key={name} className="flex min-w-0 items-center gap-1.5 font-mono text-[12.5px] text-fg-2">
                <X size={12} strokeWidth={2.25} className="shrink-0 text-rose-400/80" aria-hidden="true" />
                <span className="break-all">{name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (item.kind === 'failed-run' && item.action?.kind === 'retry') {
    return (
      <div data-testid="inbox-status">
        <div className="flex items-center gap-2 text-[14px] text-rose-300"><StateGlyph kind="failed" size={14} />{item.reason}</div>
        <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface px-3.5 py-3 font-mono text-[12.5px] leading-relaxed text-fg-2">{item.action.errorMessage}</pre>
      </div>
    );
  }
  return null;
}

/** Sends the project a steering message, then clears the alert as Dismiss does; Undo brings the card back but cannot unsend. */
function nudgeAndDismiss(item: InboxItem, message: string) {
  return async (): Promise<() => Promise<void>> => {
    await api.resumeConversation(item.conversationId, { message });
    return dismissAlert(item.id);
  };
}

/** One button that sends the project a steering message and clears the card. */
function NudgeButton({ item, label, primary, busy, go }: {
  item: InboxItem;
  label: string;
  primary?: boolean;
  busy: boolean;
  go: (label: string, perform: () => Promise<(() => Promise<void>) | null>) => () => Promise<void>;
}): JSX.Element | null {
  const message = nudgeText(item);
  if (!message) return null;
  return (
    <button
      type="button"
      title={message}
      disabled={busy}
      onClick={go(`Sent to ${item.projectTitle}`, nudgeAndDismiss(item, message))}
      className={primary ? PRIMARY : OUTLINED}
    >
      {label}
    </button>
  );
}

/** An option's title, with `Recommended` on the title's own line, and its description at full width beneath. */
function OptionText({ label, description, recommended, enterHint = true }: { label: string; description?: string | null; recommended?: boolean; enterHint?: boolean }): JSX.Element {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-[14px] font-medium leading-snug text-fg break-words">{label}</span>
        {recommended && <span className="flex shrink-0 items-center gap-1.5 pt-px text-[12px] text-fg-2">Recommended{enterHint && ENTER}</span>}
      </span>
      {description && <span className="block pt-0.5 text-[13px] leading-[1.45] text-fg-2 break-words">{description}</span>}
    </span>
  );
}

/**
 * Everything under an item's heading: cold-read context, inline artifact,
 * unified option cards or one-click recommendation card, reply input, and
 * quiet consequence/escape-hatch footer.
 */
export function InboxBody({ item, outcome, run, onUndo }: {
  item: InboxItem;
  outcome: InboxOutcome | undefined;
  run: RunAction;
  onUndo: (item: InboxItem) => void;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  // An edit to the card's draft is kept with the item until it is sent or the request changes.
  const [draftText, setDraftTextState] = useState<string | undefined>(() => readDraft(item)?.edit ?? item.artifact?.body);
  const setDraftText = (next: string) => {
    setDraftTextState(next);
    writeDraft(item, { edit: next === item.artifact?.body ? undefined : next });
  };
  // A new request under the same card starts from its own draft; an Undo puts the sent edit back.
  const mark = requestMark(item);
  const loadedMark = useRef(mark);
  useEffect(() => {
    const reload = () => setDraftTextState(readDraft(item)?.edit ?? item.artifact?.body);
    if (loadedMark.current !== mark) { loadedMark.current = mark; reload(); }
    return onDraftRestored(item.id, reload);
    // The card follows its request (`mark`); the rest of `item` is read when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, item.id]);
  const held = outcome?.state === 'held' ? outcome : null;
  const error = outcome?.state === 'error' ? <p className="text-[12.5px] text-rose-400">{outcome.message}</p> : null;
  const go = (label: string, perform: () => Promise<(() => Promise<void>) | null>) => async () => {
    setBusy(true);
    try { await run(item, label, perform); } finally { setBusy(false); }
  };
  const answered = held && <Answered outcome={held} onUndo={() => onUndo(item)} />;
  const gap = 'gap-4';
  const action = item.action;

  if (action?.kind === 'decision') {
    const draftEdited = Boolean(item.artifact?.editable && draftText !== undefined && draftText !== item.artifact.body);
    const controls = !held ? (
      <>
        {action.canPark && action.threadSeq !== undefined && (
          <button
            type="button"
            disabled={busy}
            title="Move to project backlog without cancelling"
            onClick={go('Parked', putAway(item, action.threadSeq, 'park'))}
            className={QUIET}
          >
            <Clock3 size={13} strokeWidth={1.75} aria-hidden="true" />Park
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          title="Decline to answer this question and tell the project"
          onClick={go('Dismissed', answerDecision(item, action.decisionId, '', 'dismiss'))}
          className={QUIET}
        >
          <X size={13} strokeWidth={1.75} aria-hidden="true" />Dismiss
        </button>
      </>
    ) : null;

    return (
      <div className={`flex flex-col ${gap}`} data-testid="inbox-body">
        <ContextBlock bullets={item.context} fallback={item.detail} />
        <MetricsBlock metrics={item.metrics} />
        {item.artifact && (
          <ArtifactBlock
            artifact={item.artifact}
            draftValue={draftText}
            onDraftChange={item.artifact.editable ? setDraftText : undefined}
          />
        )}
        {answered || (action.options.length > 0 && (
          <div className="flex flex-col gap-2" role="group" aria-label="Options">
            {action.options.map((option, idx) => {
              const carriesEdit = Boolean(draftEdited && draftText && (option.recommended || (!action.options.some((o) => o.recommended) && idx === 0)));
              const replyPayload = carriesEdit
                ? `${option.label}\n\nEdited draft:\n${draftText}`
                : option.label;
              return (
                <button
                  key={option.label}
                  type="button"
                  disabled={busy}
                  data-testid="inbox-option"
                  onClick={go(option.label, answerDecision(item, action.decisionId, replyPayload))}
                  className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60 cursor-pointer ${
                    option.recommended
                      ? 'border-line-2 bg-surface/90 hover:bg-surface'
                      : 'border-line/80 hover:border-line-2 hover:bg-surface/50'
                  }`}
                >
                  <OptionText label={carriesEdit ? `${option.label} (edited)` : option.label} description={option.description} recommended={option.recommended} />
                </button>
              );
            })}
          </div>
        ))}
        {error}
        {!held && (
          <InboxReply
            item={item}
            run={run}
            placeholder={action.options.length > 0 ? 'Reply in your own words…' : 'Reply…'}
            label={`Reply to ${item.projectTitle}`}
          />
        )}
        <StakesFooter ifUnanswered={item.ifUnanswered} controls={controls} />
      </div>
    );
  }

  if (action?.kind === 'plugin') {
    return <PluginBody item={item} action={action} held={held} answered={answered} error={error} busy={busy} setBusy={setBusy} go={go} run={run} />;
  }

  // A failing PR or a failed run: its status, context, what to do, and Dismiss.
  return <AlertBody item={item} held={held} answered={answered} error={error} busy={busy} go={go} run={run} />;
}

type PluginAction = Extract<NonNullable<InboxItem['action']>, { kind: 'plugin' }>;
type Go = (label: string, perform: () => Promise<(() => Promise<void>) | null>) => () => Promise<void>;

/** Notes drawn on a card's screenshots, held until the reply that carries them is sent. */
function useCardNotes(item: InboxItem): { api: ImageNotesApi; clear: () => void } {
  const [notes, setNotes] = useState<PendingAnnotation[]>(() => readDraft(item)?.notes ?? []);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    writeDraft(item, { notes: notes.length ? notes : undefined });
    // Written for the request the card shows now; a changed request has already cleared them below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes]);
  // Notes drawn for an earlier request are not carried to a new one; an Undo puts sent notes back.
  const mark = requestMark(item);
  const loadedMark = useRef(mark);
  useEffect(() => {
    const reload = () => setNotes(readDraft(item)?.notes ?? []);
    if (loadedMark.current !== mark) { loadedMark.current = mark; reload(); }
    return onDraftRestored(item.id, reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, item.id]);
  const api = useMemo<ImageNotesApi>(() => ({
    notes,
    add: ({ messageId, src, path, label, box, note }) => setNotes((all) => [...all, {
      id: `note-${Date.now()}-${all.length}`, messageId, quote: label, note, createdAt: Date.now(),
      image: { src, ...(path ? { path } : {}), box },
    }]),
    update: (id, note) => setNotes((all) => all.map((n) => (n.id === id ? { ...n, note } : n))),
    remove: (id) => setNotes((all) => all.filter((n) => n.id !== id)),
  }), [notes]);
  return { api, clear: () => setNotes([]) };
}

function noteCount(n: number): string {
  return n === 1 ? '1 note' : `${n} notes`;
}

type PluginOption = PluginAction['options'][number];
interface QuestionGroup { question: string; options: PluginOption[] }

/** A plugin item's options by the question each answers, or null when they answer one question. */
export function questionGroups(options: PluginOption[]): QuestionGroup[] | null {
  if (!options.some((o) => o.question)) return null;
  const groups: QuestionGroup[] = [];
  for (const option of options) {
    const question = option.question ?? '';
    const group = groups.find((g) => g.question === question);
    if (group) group.options.push(option);
    else groups.push({ question, options: [option] });
  }
  return groups;
}

/** What an answer to several questions shows while it is held: one line per question. */
function answersLabel(groups: QuestionGroup[], picks: PluginOption[]): string {
  return picks.map((o, i) => (groups.length > 1 ? `${i + 1}. ${o.label}` : o.label)).join('\n');
}

/** A card that asks several questions: one pick per question, recommended ones picked to start, sent together. */
function QuestionGroups({ groups, busy, onSend }: {
  groups: QuestionGroup[];
  busy: boolean;
  onSend: (picks: PluginOption[]) => void;
}): JSX.Element {
  const [picked, setPicked] = useState<Array<string | null>>(() => groups.map((g) => g.options.find((o) => o.recommended)?.id ?? null));
  const missing = picked.findIndex((id) => id === null);
  const picks = groups.map((g, i) => g.options.find((o) => o.id === picked[i])).filter(Boolean) as PluginOption[];
  return (
    <div className="flex flex-col gap-5" data-testid="inbox-question-groups">
      {groups.map((group, gi) => (
        <div key={group.question || gi} className="flex flex-col gap-2" role="radiogroup" aria-label={group.question || `Question ${gi + 1}`}>
          {group.question && (
            <p className="flex gap-2 text-[14px] font-medium leading-snug text-fg">
              <span className="shrink-0 tabular-nums text-fg-3">{gi + 1}</span>
              <span className="min-w-0 break-words text-balance">{group.question}</span>
            </p>
          )}
          {group.options.map((option) => {
            const on = picked[gi] === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy}
                data-testid="inbox-option"
                onClick={() => setPicked((all) => all.map((id, i) => (i === gi ? option.id : id)))}
                className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60 cursor-pointer ${
                  on ? 'border-fg-3 bg-surface/90' : 'border-line/80 hover:border-line-2 hover:bg-surface/50'
                }`}
              >
                <span className={`mt-[3px] grid size-[15px] shrink-0 place-items-center rounded-full border ${on ? 'border-fg' : 'border-fg-3/70'}`} aria-hidden="true">
                  {on && <span className="size-[7px] rounded-full bg-fg" />}
                </span>
                <OptionText label={option.label} description={option.description} recommended={option.recommended} enterHint={false} />
              </button>
            );
          })}
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={busy || missing >= 0}
          title={missing >= 0 ? `Pick an answer to question ${missing + 1} first` : undefined}
          onClick={() => onSend(picks)}
          data-testid="inbox-send-answers"
          className={PRIMARY}
        >
          {groups.length === 1 ? 'Send answer' : groups.length === 2 ? 'Send both answers' : `Send ${groups.length} answers`}
        </button>
      </div>
    </div>
  );
}

function PluginBody({ item, action, held, answered, error, busy, setBusy, go, run }: {
  item: InboxItem;
  action: PluginAction;
  held: Extract<InboxOutcome, { state: 'held' }> | null;
  answered: JSX.Element | null | false;
  error: JSX.Element | null;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  go: Go;
  run: RunAction;
}): JSX.Element {
  const gap = 'gap-4';
  const notes = useCardNotes(item);
  const canNote = Boolean(action.allowReply && item.artifact?.images?.length);
  const images = item.artifact?.images ?? [];
  // An option picked with notes drawn sends them with it, and they clear once it has gone.
  const groups = questionGroups(action.options);
  const send = async (optionId: string, shown: string) => {
    const pending = canNote ? notes.api.notes : [];
    const note = pending.length ? pluginNotesMessage(pending, images, '') : undefined;
    const label = pending.length ? `${shown}, with ${noteCount(pending.length)}` : shown;
    setBusy(true);
    try {
      if (await run(item, label, () => runPluginOption(action.pluginId, action.itemId, optionId, note))) notes.clear();
    } finally { setBusy(false); }
  };
  const pick = (option: PluginOption) => send(option.id, option.label);
  const controls = !held && action.dismissible !== false ? (
    <button
      type="button"
      disabled={busy}
      title="Snooze this check-in for now"
      onClick={go('Snoozed', () => dismissPluginItem(item.id))}
      className={QUIET}
    >
      <X size={13} strokeWidth={1.75} aria-hidden="true" />Dismiss
    </button>
  ) : null;

  return (
    <ImageNotesContext.Provider value={canNote ? notes.api : null}>
    <div className={`flex flex-col ${gap}`} data-testid="inbox-body">
      <ContextBlock bullets={item.context} fallback={item.detail} />
      {item.artifact && <ArtifactBlock artifact={item.artifact} noteScope={canNote ? item.id : undefined} />}
      {answered || (groups ? (
        <QuestionGroups key={action.options.map((o) => o.id).join(",")} groups={groups} busy={busy} onSend={(picks) => void send(picks.map((o) => o.id).join(','), answersLabel(groups, picks))} />
      ) : action.options.length > 0 && (
        <div className="flex flex-col gap-2" role="group" aria-label="Options">
          {action.options.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={busy}
              data-testid="inbox-option"
              onClick={() => void pick(option)}
              className={`flex w-full items-start gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60 cursor-pointer ${
                option.recommended
                  ? 'border-line-2 bg-surface/90 hover:bg-surface'
                  : 'border-line/80 hover:border-line-2 hover:bg-surface/50'
              }`}
            >
              <OptionText label={option.label} description={option.description} recommended={option.recommended} />
            </button>
          ))}
        </div>
      ))}
      {error}
      {!held && action.allowReply && (
        <InboxReply
          item={item}
          run={run}
          placeholder={action.replyPlaceholder ?? (action.options.length > 0 ? 'Reply in your own words…' : 'Reply…')}
          label={`Reply to ${item.section?.label ?? item.projectTitle}`}
          notes={canNote ? notes.api : undefined}
          onSent={notes.clear}
        />
      )}
      <StakesFooter ifUnanswered={item.ifUnanswered} controls={controls} />
    </div>
    </ImageNotesContext.Provider>
  );
}

function AlertBody({ item, held, answered, error, busy, go, run }: {
  item: InboxItem;
  held: Extract<InboxOutcome, { state: 'held' }> | null;
  answered: JSX.Element | null | false;
  error: JSX.Element | null;
  busy: boolean;
  go: Go;
  run: RunAction;
}): JSX.Element {
  const gap = 'gap-4';
  const action = item.action;
  let buttons: JSX.Element;
  if (action?.kind === 'retry') {
    buttons = <button type="button" disabled={busy} onClick={go('Retrying', () => retryRun(item.conversationId))} className={PRIMARY}>Retry{ENTER}</button>;
  } else if (item.kind === 'failing-pr' && item.href) {
    buttons = (
      <>
        <a href={item.href} target="_blank" rel="noreferrer" className={PRIMARY} style={LINK_AS_BUTTON}>Open PR<ExternalLink size={13} className="opacity-60" aria-hidden="true" /></a>
        <NudgeButton item={item} label="Ask project to fix" busy={busy} go={go} />
      </>
    );
  } else {
    buttons = <NudgeButton item={item} label="Ask project to check" primary busy={busy} go={go} />;
  }

  const alertControls = !held ? (
    <button
      type="button"
      disabled={busy}
      title="Clear this alert from Inbox until its status changes"
      onClick={go('Dismissed', () => dismissAlert(item.id))}
      className={QUIET}
    >
      <X size={13} strokeWidth={1.75} aria-hidden="true" />Dismiss
    </button>
  ) : null;

  return (
    <div className={`flex flex-col ${gap}`} data-testid="inbox-body">
      <Status item={item} />
      <ContextBlock bullets={item.context} fallback={item.kind === 'failed-run' ? null : item.detail} />
      <div className="flex flex-wrap items-center gap-2" data-testid="inbox-actions">
        {answered || buttons}
      </div>
      {error}
      {!held && <InboxReply item={item} run={run} placeholder="Write to the project…" label={`Message ${item.projectTitle}`} />}
      <StakesFooter ifUnanswered={item.ifUnanswered} controls={alertControls} />
    </div>
  );
}

/** Where a typed reply goes: the card or thread it answers, held with Undo, or else the conversation itself. */
export function replyPerformer(item: InboxItem, text: string): (() => Promise<(() => Promise<void>) | null>) | null {
  const action = item.action;
  if (action?.kind === 'decision') return answerDecision(item, action.decisionId, text);
  if (action?.kind === 'plugin' && (action.allowReply || item.working)) return () => runPluginOption(action.pluginId, action.itemId, 'reply', text);
  return null;
}

/** A one-line reply under the item; Enter sends. Its label names who reads it. */
export function InboxReply({ item, run, placeholder, label, notes, onSent }: {
  item: InboxItem;
  run: RunAction;
  placeholder: string;
  label: string;
  /** Notes drawn on the card's screenshots; they lead the reply when it is sent. */
  notes?: ImageNotesApi;
  onSent?: () => void;
}): JSX.Element {
  const [text, setTextState] = useState(() => readDraft(item)?.text ?? '');
  // Words typed before the item asked something else: shown aside, never sent unless put back.
  const [earlier, setEarlier] = useState<string | null>(() => readDraft(item)?.earlier ?? null);
  const setText = (next: string) => {
    setTextState(next);
    writeDraft(item, { text: next || undefined });
  };
  const mark = requestMark(item);
  const loadedMark = useRef(mark);
  useEffect(() => {
    const reload = () => {
      const draft = readDraft(item);
      setTextState(draft?.text ?? '');
      setEarlier(draft?.earlier ?? null);
    };
    // The request changed under a mounted box (a refresh, a new turn): what was typed moves aside.
    if (loadedMark.current !== mark) { loadedMark.current = mark; reload(); }
    return onDraftRestored(item.id, reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, item.id]);
  const putBack = () => {
    if (!earlier) return;
    const joined = text.trim() ? `${text.trimEnd()} ${earlier}` : earlier;
    setTextState(joined);
    setEarlier(null);
    writeDraft(item, { text: joined, earlier: undefined });
  };
  const discardEarlier = () => {
    setEarlier(null);
    writeDraft(item, { earlier: undefined });
  };
  const pending = notes?.notes ?? [];
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    const typed = text.trim();
    if ((!typed && !pending.length) || state === 'sending') return;
    const toSource = item.action?.kind === 'plugin';
    const message = toSource ? pluginNotesMessage(pending, item.artifact?.images ?? [], typed) : formatAnnotatedMessage(pending, typed);
    const held = replyPerformer(item, message);
    const shown = toSource && pending.length ? [typed, `With ${noteCount(pending.length)} on the screenshots`].filter(Boolean).join('\n') : message;
    setState('sending');
    setError(null);
    try {
      if (held) {
        // The held reply shows, with Undo, where the item's buttons were; a failure keeps what was typed.
        const ok = await run(item, shown, held);
        setState('idle');
        if (!ok) return;
      } else {
        await api.resumeConversation(item.conversationId, { message });
        setState('sent');
      }
      setText('');
      if (earlier) discardEarlier();
      onSent?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState('error');
    }
  };

  return (
    <div>
      {earlier && (
        <div className="mb-2 rounded-[10px] bg-white/[0.045] px-3 py-2" data-testid="inbox-earlier-reply">
          <p className="text-[12px] leading-4 text-fg-3">Not sent. You wrote this before the request changed:</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-[1.45] text-fg-2">{earlier}</p>
          <div className="mt-1.5 flex items-center gap-4 text-[12.5px]">
            <button type="button" onClick={putBack} className="text-fg-2 hover:text-fg cursor-pointer">Put back in reply</button>
            <button type="button" onClick={discardEarlier} className="text-fg-3 hover:text-fg-2 cursor-pointer">Discard</button>
          </div>
        </div>
      )}
      {notes && pending.length > 0 && (
        <ul className="mb-2 flex flex-col gap-1.5" aria-label="Notes that send with your reply" data-testid="inbox-reply-notes">
          {pending.map((n) => (
            <li key={n.id} className="flex items-center gap-3 rounded-[10px] bg-white/[0.045] py-1.5 pl-1.5 pr-1">
              {n.image && <BoxThumb src={n.image.src} box={n.image.box} />}
              <span className="min-w-0 flex-1 break-words text-[13px] leading-[1.45] text-fg-2 line-clamp-2">{n.note}</span>
              <button
                type="button"
                aria-label="Remove this note"
                title="Remove this note"
                onClick={() => notes.remove(n.id)}
                className="grid size-7 shrink-0 place-items-center rounded-md text-fg-3 hover:bg-white/[0.06] hover:text-fg-2 cursor-pointer"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex h-10 items-center gap-2 rounded-xl border border-line bg-surface pl-3.5 pr-2 focus-within:border-line-2">
        <input
          value={text}
          onChange={(event) => { setText(event.target.value); if (state !== 'sending') setState('idle'); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder={placeholder}
          aria-label={label}
          data-testid="inbox-reply"
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-fg placeholder:text-fg-3 outline-none"
        />
        <button
          type="button"
          aria-label={`Send to ${item.projectTitle}`}
          title={`Send to ${item.projectTitle}`}
          disabled={(!text.trim() && !pending.length) || state === 'sending'}
          onClick={() => void send()}
          className={`flex size-6.5 shrink-0 items-center justify-center rounded-full cursor-pointer disabled:cursor-default ${text.trim() || pending.length ? 'bg-fg text-bg' : 'bg-surface-2 text-fg-3'}`}
        >
          <ArrowUp size={13} />
        </button>
      </div>
      {state === 'sent' && <div className="pt-2 text-[12.5px] text-fg-3">Sent to {item.projectTitle}</div>}
      {state === 'error' && error && <div className="pt-2 text-[12.5px] text-rose-400">{error}</div>}
    </div>
  );
}
