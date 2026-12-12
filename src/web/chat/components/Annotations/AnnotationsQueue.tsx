/**
 * Inbox → Annotations: the notes pinned on the screen, laid out as the Inbox
 * is. On the left, queued notes with their close-ups (Fix all on their heading, or Fix
 * N once some are ticked), notes a session is fixing, then dealt-with notes under
 * Resolved. On the right, the selected note: its screenshot (close-up or whole
 * screen), the note, its actions, and the captured page details folded away.
 * j/k move through the rows. On a phone a row opens its note full width.
 */

import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Crosshair, Loader2 } from 'lucide-react';
import type { Annotation, AnnotationListResponse } from '@/types/annotations';
import type { UnifiedConversationSummary } from '../../types';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { useConversations } from '../../contexts/ConversationsContext';
import { OUTLINED, PRIMARY, QUIET } from '../Inbox/InboxActions';
import { shortClock } from '../Inbox/inbox-view';
import { annotationImageUrl, deleteAnnotation, launchFix, updateAnnotation, useAnnotations, useRefreshAnnotations } from './annotations-client';
import { useAnnotate } from './AnnotationsProvider';
import { conversationTitle } from '../CommandPalette/command-palette-search';
import { cropFrame } from './capture';
import { useFixModel } from './fix-model';
import { LaunchModelPicker } from '../Composer/LaunchModelPicker';
import { launchChoiceRequest } from '../Composer/launch-choice';
import '../shared/stepped-list.css';

function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

function isOpen(item: Annotation): boolean {
  return item.status === 'open' || item.status === 'in_progress';
}

function Thumb({ item, size = 'row' }: { item: Annotation; size?: 'row' }): JSX.Element {
  const box = size === 'row' ? 'h-[46px] w-[64px]' : '';
  if (!item.images.crop) return <span className={`${box} shrink-0 rounded-[6px] border border-line bg-bg`} />;
  return (
    <img
      src={annotationImageUrl(item.id, 'crop')}
      alt=""
      loading="lazy"
      className={`${box} shrink-0 rounded-[6px] border border-line bg-bg object-cover object-left`}
    />
  );
}

/** How a fix session is getting on, in words, from the session list's live status. */
function fixState(session: UnifiedConversationSummary | undefined): { running: boolean; text: string } {
  if (!session) return { running: false, text: 'Fix session' };
  if (session.status === 'ongoing' || session.status === 'pending') return { running: true, text: 'Fixing now' };
  return { running: false, text: 'Fix session stopped, check it' };
}

function Row({ item, session, selected, checked, selecting, now, onSelect, onCheck }: {
  item: Annotation;
  session: UnifiedConversationSummary | undefined;
  selected: boolean;
  checked: boolean;
  selecting: boolean;
  now: number;
  onSelect: () => void;
  onCheck: () => void;
}): JSX.Element {
  const done = !isOpen(item);
  const state = item.status === 'in_progress' ? fixState(session) : null;
  return (
    <div
      data-annotation-row={item.id}
      aria-current={selected ? 'true' : undefined}
      className={`stepped-row group relative flex w-full min-w-0 items-start transition-colors ${
        selected ? '' : 'hover:bg-white/[0.035]'
      }`}
    >
      <button type="button" onClick={onSelect} className={`stepped-pad flex min-w-0 flex-1 items-start gap-3 px-3.5 py-3 text-left cursor-pointer ${done ? 'opacity-60' : ''}`}>
        <Thumb item={item} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline justify-between gap-3">
            <span className="line-clamp-2 min-w-0 break-words text-[13.5px] font-medium leading-[19px] text-fg">{item.note}</span>
            <span className="shrink-0 text-[12px] leading-[19px] tabular-nums text-fg-3">{shortClock(Date.parse(item.createdAt), now)}</span>
          </span>
          <span className="mt-[3px] flex min-w-0 items-center justify-between gap-3 text-[12px] leading-4">
            <span className="min-w-0 truncate text-fg-2/80">{item.context.screen}</span>
            {state && (
              <span className="flex shrink-0 items-center gap-1.5 text-fg-2">
                {state.running && <Loader2 size={12} className="animate-spin text-accent" aria-hidden="true" />}
                {state.text}
              </span>
            )}
          </span>
        </span>
      </button>
      {item.status === 'open' && (
        // Sits on the close-up's corner, so every row's close-up shares one left edge.
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={checked ? 'Leave out of the fix' : 'Pick for the fix'}
          onClick={onCheck}
          className={`absolute left-[5px] top-[7px] hidden h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-opacity md:flex cursor-pointer ${
            checked ? 'border-accent bg-accent text-bg' : 'border-line-2 bg-surface text-transparent hover:border-fg-3'
          } ${checked || selecting ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
        >
          <Check size={12} strokeWidth={3} />
        </button>
      )}
    </div>
  );
}

function ContextList({ item, imagesDir }: { item: Annotation; imagesDir: string }): JSX.Element {
  const ctx = item.context;
  const rows: Array<[string, string]> = [
    ['Screen', ctx.screen],
    ['Address', ctx.url],
    ['Components', ctx.components.join(' < ') || 'None found'],
    ['Selector', ctx.selector ?? 'None, a dragged region'],
    ['Picked', ctx.mode === 'region' ? 'Dragged region' : 'One element'],
    ['Spot', `${ctx.rect.width} × ${ctx.rect.height} px, ${ctx.rect.x} px from the left, ${ctx.rect.y} px from the top`],
    ['Viewport', `${ctx.viewport.width} × ${ctx.viewport.height} px, ${ctx.device}`],
    ...(ctx.text ? [['Text', ctx.text] as [string, string]] : []),
    ['Captured', new Date(item.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })],
    ['Fix in', item.target.workingDirectory],
    ...(item.images.crop ? [['Close-up', `${imagesDir}/${item.id}-crop.png`] as [string, string]] : []),
    ...(item.images.full ? [['Whole screen', `${imagesDir}/${item.id}-full.png`] as [string, string]] : []),
  ];
  return (
    <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-2 pt-3 text-[12.5px] leading-[1.5]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-fg-3">{label}</dt>
          <dd className={`min-w-0 break-words text-fg-2 ${['Address', 'Selector', 'Close-up', 'Whole screen', 'Components', 'Fix in'].includes(label) ? 'font-mono text-[11.5px]' : ''}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Detail({ item, session, imagesDir, onChanged, onRemoved }: {
  item: Annotation;
  session: UnifiedConversationSummary | undefined;
  imagesDir: string;
  onChanged: () => void;
  onRemoved: () => void;
}): JSX.Element {
  const navigate = useNavigate();
  const { serverConfig } = usePreferencesContext();
  const { invalidateConversations } = useConversations();
  const fixModel = useFixModel();
  const [view, setView] = useState<'crop' | 'full'>(item.images.crop ? 'crop' : 'full');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.note);
  const [busy, setBusy] = useState<'fix' | 'resolve' | 'requeue' | 'delete' | 'save' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = isOpen(item);

  const act = async (kind: NonNullable<typeof busy>, perform: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await perform();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const fixNow = () => act('fix', async () => {
    const launched = await launchFix([item.id], launchChoiceRequest(fixModel.choice, fixModel.options.defaults), serverConfig?.defaultPermissionMode).catch((err: unknown) => {
      throw new Error(`Could not start the fix session: ${err instanceof Error ? err.message : String(err)}`);
    });
    onChanged();
    void invalidateConversations();
    void navigate(launched.url);
  });

  const hasImage = item.images.crop || item.images.full;
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-4 pt-4 pb-12 md:px-8 md:pt-6" data-testid="annotation-detail">
      {hasImage && (
        <div className="flex flex-col gap-2.5">
          {item.images.crop && item.images.full && (
            <div className="flex self-start rounded-md border border-line p-0.5 text-[12.5px]" role="tablist" aria-label="Screenshot">
              {(['crop', 'full'] as const).map((variant) => (
                <button
                  key={variant}
                  type="button"
                  role="tab"
                  aria-selected={view === variant}
                  onClick={() => setView(variant)}
                  className={`rounded-[5px] px-2.5 py-1 cursor-pointer ${view === variant ? 'bg-surface-2 text-fg' : 'text-fg-3 hover:text-fg-2'}`}
                >
                  {variant === 'crop' ? 'Cropped' : 'Full screen'}
                </button>
              ))}
            </div>
          )}
          {/* Shown at the size it had on screen, never blown up: a small button's close-up stays button-sized. */}
          <a href={annotationImageUrl(item.id, view)} target="_blank" rel="noreferrer" className="block self-start max-w-full overflow-hidden rounded-[10px] border border-line bg-bg">
            <img
              src={annotationImageUrl(item.id, view)}
              alt={view === 'crop' ? 'Close-up of the spot' : 'The whole screen with the spot outlined'}
              style={{ width: view === 'crop' ? cropFrame(item.context.rect, item.context.viewport).width : item.context.viewport.width }}
              className={`mx-auto block h-auto max-w-full object-contain ${view === 'crop' ? 'max-h-[420px]' : 'max-h-[520px]'}`}
              data-testid="annotation-detail-image"
            />
          </a>
        </div>
      )}

      {editing ? (
        <div className="flex flex-col gap-2">
          <textarea
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={4}
            className="w-full resize-y rounded-md border border-line bg-bg px-3 py-2 text-[14px] leading-[1.55] text-fg focus:border-accent/60 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button type="button" className={QUIET} onClick={() => { setDraft(item.note); setEditing(false); }}>Cancel</button>
            <button
              type="button"
              className={PRIMARY}
              disabled={!draft.trim() || busy !== null}
              onClick={() => void act('save', async () => { await updateAnnotation(item.id, { note: draft }); setEditing(false); onChanged(); })}
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => { setDraft(item.note); setEditing(true); }}
          title="Edit the note"
          className="whitespace-pre-wrap break-words text-left text-[15px] leading-[1.6] text-fg cursor-text"
          data-testid="annotation-note"
        >
          {item.note}
        </button>
      )}

      {item.status === 'in_progress' && item.sessionUrl && (
        <div className="flex flex-col gap-0.5 rounded-[10px] border border-line bg-surface/50 px-3.5 py-2.5 text-[13px] leading-[1.5]" data-testid="annotation-fix-session">
          <span className="flex items-center gap-1.5 text-fg">
            {fixState(session).running && <Loader2 size={13} className="animate-spin text-accent" aria-hidden="true" />}
            {fixState(session).running ? 'A session is fixing this now' : session ? 'The fix session has stopped' : 'Sent to a fix session'}
          </span>
          <span className="text-fg-3">
            {fixState(session).running
              ? `In ${session ? conversationTitle(session) : item.sessionId}`
              : 'Open it to see what changed, then resolve the note or put it back in the queue'}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {/* Left of Fix now, as on the note card and beside Fix all. */}
        {!item.sessionUrl && open && (
          <div className="-ml-2 flex">
          <LaunchModelPicker
            value={fixModel.choice}
            options={fixModel.options}
            onChange={fixModel.setChoice}
            label="Model for the fix"
            testId="annotation-detail-model"
          />
          </div>
        )}
        {item.sessionUrl ? (
          <button type="button" className={PRIMARY} onClick={() => void navigate(item.sessionUrl!)} data-testid="annotation-open-session">
            Open session<ArrowUpRight size={14} aria-hidden="true" />
          </button>
        ) : open ? (
          <button type="button" className={PRIMARY} disabled={busy !== null} onClick={() => void fixNow()} data-testid="annotation-detail-fix">
            {busy === 'fix' && <Loader2 size={13} className="animate-spin" />}
            {busy === 'fix' ? 'Starting session' : 'Fix now'}
          </button>
        ) : null}
        {item.status === 'in_progress' && (
          <button
            type="button"
            className={OUTLINED}
            disabled={busy !== null}
            onClick={() => void act('requeue', async () => { await updateAnnotation(item.id, { status: 'open', sessionId: null }); onChanged(); })}
            data-testid="annotation-requeue"
          >
            Back to the queue
          </button>
        )}
        <button
          type="button"
          className={item.status === 'in_progress' ? QUIET : OUTLINED}
          disabled={busy !== null}
          onClick={() => void act('resolve', async () => { await updateAnnotation(item.id, { status: open ? 'resolved' : 'open' }); onChanged(); })}
        >
          {open ? 'Resolve' : 'Reopen'}
        </button>
        {confirmDelete ? (
          <span className="flex items-center gap-1 text-[13px] text-fg-2">
            <span className="px-1">Delete this note and its screenshots?</span>
            <button
              type="button"
              className={`${QUIET} text-rose-300 hover:text-rose-200`}
              disabled={busy !== null}
              onClick={() => void act('delete', async () => { await deleteAnnotation(item.id); onRemoved(); })}
            >
              Delete
            </button>
            <button type="button" className={QUIET} onClick={() => setConfirmDelete(false)}>Keep</button>
          </span>
        ) : (
          <button type="button" className={QUIET} onClick={() => setConfirmDelete(true)}>Delete</button>
        )}
      </div>
      {error && <p className="text-[13px] leading-[1.5] text-rose-300" role="alert" data-testid="annotation-error">{error}</p>}

      <div className="border-t border-line/70 pt-3">
        <button
          type="button"
          aria-expanded={showContext}
          onClick={() => setShowContext((v) => !v)}
          className="flex items-center gap-1.5 text-[13px] text-fg-2 hover:text-fg cursor-pointer"
        >
          <ChevronRight size={14} className={`transition-transform ${showContext ? 'rotate-90' : ''}`} aria-hidden="true" />
          Captured context
        </button>
        {showContext && <ContextList item={item} imagesDir={imagesDir} />}
      </div>
    </div>
  );
}

function Empty(): JSX.Element {
  const { start } = useAnnotate();
  return (
    <div className="flex flex-col items-start gap-3 px-1 py-4 text-[13.5px] text-fg-3">
      <span>No notes yet</span>
      <button type="button" className={OUTLINED} onClick={start}><Crosshair size={14} />Annotate the screen</button>
    </div>
  );
}

export function AnnotationsQueueView({ data, onChanged }: { data: AnnotationListResponse; onChanged: () => void }): JSX.Element {
  const navigate = useNavigate();
  const { serverConfig } = usePreferencesContext();
  const { conversations, invalidateConversations } = useConversations();
  const fixModel = useFixModel();
  const sessionOf = (item: Annotation) => (item.sessionId ? conversations.find((c) => c.conversationId === item.sessionId) : undefined);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [showResolved, setShowResolved] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const now = Date.now();

  const openItems = useMemo(() => data.annotations.filter(isOpen), [data.annotations]);
  const queued = useMemo(() => openItems.filter((item) => item.status === 'open'), [openItems]);
  const fixing = useMemo(() => openItems.filter((item) => item.status === 'in_progress'), [openItems]);
  const doneItems = useMemo(() => data.annotations.filter((item) => !isOpen(item)), [data.annotations]);
  const rows = useMemo(() => [...queued, ...fixing, ...(showResolved ? doneItems : [])], [queued, fixing, doneItems, showResolved]);
  const current = data.annotations.find((item) => item.id === selectedId) ?? rows[0] ?? null;
  const opened = openId ? data.annotations.find((item) => item.id === openId) ?? null : null;
  const fixable = queued;
  const picked = fixable.filter((item) => checked.has(item.id));
  const batch = picked.length ? picked : fixable;

  const toggle = useCallback((id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const fixBatch = async () => {
    if (!batch.length) return;
    setLaunching(true);
    setLaunchError(null);
    try {
      const dirs = new Set(batch.map((item) => item.target.workingDirectory));
      if (dirs.size > 1) throw new Error('These notes are for different folders. Tick the ones for one folder and fix those first');
      const launched = await launchFix(batch.map((item) => item.id), launchChoiceRequest(fixModel.choice, fixModel.options.defaults), serverConfig?.defaultPermissionMode).catch((err: unknown) => {
        throw new Error(`Could not start the fix session: ${err instanceof Error ? err.message : String(err)}`);
      });
      setChecked(new Set());
      onChanged();
      void invalidateConversations();
      void navigate(launched.url);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunching(false);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target) || !isDesktop() || !rows.length) return;
      const at = Math.max(0, rows.findIndex((item) => item.id === current?.id));
      if (event.key === 'j' || event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedId(rows[Math.min(rows.length - 1, at + 1)].id);
      } else if (event.key === 'k' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedId(rows[Math.max(0, at - 1)].id);
      } else if (event.key === 'x' && current && current.status === 'open') {
        event.preventDefault();
        toggle(current.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, current, toggle]);

  useEffect(() => {
    if (current) listRef.current?.querySelector(`[data-annotation-row="${CSS.escape(current.id)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const select = (id: string) => {
    setSelectedId(id);
    if (!isDesktop()) setOpenId(id);
  };

  const removed = () => {
    setSelectedId(null);
    setOpenId(null);
    onChanged();
  };

  const row = (item: Annotation) => (
    <Row
      key={item.id}
      item={item}
      session={sessionOf(item)}
      now={now}
      selected={item.id === current?.id}
      checked={checked.has(item.id)}
      selecting={checked.size > 0}
      onSelect={() => select(item.id)}
      onCheck={() => toggle(item.id)}
    />
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex w-full shrink-0 flex-col md:w-[410px] md:border-r md:border-line lg:w-[440px]">
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 md:px-4" data-testid="annotations-list">
          {openItems.length === 0 && doneItems.length === 0 && <Empty />}
          {queued.length > 0 && (
            <section className="pt-4">
              <div className="flex min-h-8 items-center gap-2.5 px-1 pb-2.5">
                <h2 className="text-[13.5px] font-semibold leading-5 text-fg">Queued</h2>
                <span aria-hidden="true" className="h-px min-w-6 flex-1 bg-line" />
                {checked.size > 0 && (
                  <button type="button" className={QUIET} onClick={() => setChecked(new Set())}>Clear</button>
                )}
                <LaunchModelPicker
                  value={fixModel.choice}
                  options={fixModel.options}
                  onChange={fixModel.setChoice}
                  label="Model for the fix"
                  testId="annotations-fix-model"
                />
                <button type="button" className={PRIMARY} disabled={launching} onClick={() => void fixBatch()} data-testid="annotations-fix-all">
                  {launching && <Loader2 size={13} className="animate-spin" />}
                  {picked.length ? `Fix ${picked.length}` : 'Fix all'}
                </button>
              </div>
              {launchError && <p className="px-1 pb-2.5 text-[12.5px] leading-[1.5] text-rose-300" role="alert" data-testid="annotations-launch-error">{launchError}</p>}
              <div className="stepped-panel divide-y divide-line/60 overflow-hidden rounded-[12px] border border-line bg-surface/50" data-testid="annotations-queued">
                {queued.map(row)}
              </div>
            </section>
          )}
          {fixing.length > 0 && (
            <section className="pt-5">
              <div className="flex items-start gap-2.5 px-1 pb-2.5">
                <h2 className="text-[13.5px] font-semibold leading-5 text-fg">Being fixed</h2>
                <span aria-hidden="true" className="mt-[10px] h-px min-w-6 flex-1 bg-line" />
              </div>
              <div className="stepped-panel divide-y divide-line/60 overflow-hidden rounded-[12px] border border-line bg-surface/50" data-testid="annotations-fixing">
                {fixing.map(row)}
              </div>
            </section>
          )}
          {openItems.length === 0 && doneItems.length > 0 && <div className="px-1 pt-4 text-[13.5px] text-fg-3">Nothing open</div>}
          {doneItems.length > 0 && (
            <section className="pt-5">
              <button
                type="button"
                aria-expanded={showResolved}
                onClick={() => setShowResolved((v) => !v)}
                className="flex w-full items-center gap-1.5 px-1 pb-2.5 text-[13.5px] font-semibold text-fg hover:text-fg cursor-pointer"
                data-testid="annotations-resolved-toggle"
              >
                <ChevronRight size={14} className={`text-fg-3 transition-transform ${showResolved ? 'rotate-90' : ''}`} aria-hidden="true" />
                Resolved
                <span aria-hidden="true" className="ml-1 h-px min-w-6 flex-1 bg-line" />
              </button>
              {showResolved && (
                <div className="stepped-panel divide-y divide-line/60 overflow-hidden rounded-[12px] border border-line bg-surface/50">
                  {doneItems.map(row)}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
      {opened && (
        <div className="absolute inset-0 z-20 flex min-h-0 flex-col overflow-y-auto bg-bg md:hidden" data-testid="annotation-phone-detail">
          <button
            type="button"
            onClick={() => setOpenId(null)}
            className="flex h-11 shrink-0 items-center gap-1.5 self-start px-4 text-[13.5px] text-fg-2 hover:text-fg cursor-pointer"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Annotations
          </button>
          <Detail key={opened.id} item={opened} session={sessionOf(opened)} imagesDir={data.imagesDir} onChanged={onChanged} onRemoved={removed} />
        </div>
      )}
      <aside className="hidden min-w-0 flex-1 overflow-y-auto bg-bg-2/60 md:flex" aria-label="Annotation">
        {current && <Detail key={current.id} item={current} session={sessionOf(current)} imagesDir={data.imagesDir} onChanged={onChanged} onRemoved={removed} />}
      </aside>
    </div>
  );
}

/** The Annotations tab's body: loads the list and hands it to the view. */
export function AnnotationsQueue(): JSX.Element {
  const { data, error, isLoading } = useAnnotations();
  const refresh = useRefreshAnnotations();
  const onChanged = useCallback(() => { void refresh(); }, [refresh]);
  if (data) return <AnnotationsQueueView data={data} onChanged={onChanged} />;
  return (
    <div className="px-5 pt-3 text-[13.5px] text-fg-3">
      {isLoading ? '' : `Could not load the notes: ${error instanceof Error ? error.message : String(error)}`}
    </div>
  );
}
