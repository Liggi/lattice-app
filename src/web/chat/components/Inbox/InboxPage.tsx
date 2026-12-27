/**
 * The Inbox. Decisions lists the questions agents ask (`Decision/Collection`).
 * Work is everything else across projects that waits on the user, laid out as
 * Jobs is. On the left, Priority and All list the items in one panel each
 * (All splits Priority from Earlier); each row is the item's kind as a tinted
 * tile, its question with a fixed time, then its project and kind word. On
 * the right, the selected item's project in two lines, then the item as one
 * card (its kind, when it was sent, the question, context, options and
 * reply), then what the project is for. j/k or the arrows move through the
 * rows; Enter takes the recommended option. On a phone a row opens its item
 * full width.
 */

import { OpenerIcon } from '../Notifications/NotificationsProvider';
import React, { type JSX, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Clock3, GitPullRequest, PanelLeft, Undo2, X } from 'lucide-react';
import { rubberBand, tick, useDrag, usePress } from '@liggi/agent-ui-toolkit';
import type { InboxFeedResponse, InboxItem } from '@/types/inbox-feed';
import { REPLY_HOLD_MS } from '@/types/held-replies';
import { BackTo, SearchButton } from '../../navigation/WayAround';
import { LatticeLogo } from '../shared/LatticeLogo';
import { ProjectMark } from '../shared/ProjectMark';
import { SessionStateIcon } from '../shared/session-state-icon/SessionStateIcon';
import { ProjectAbout, ProjectTopLine } from '../shared/ProjectPositionHeader';
import { ErrorBoundary } from '../ErrorBoundary';
import { FeedbackInboxBody } from '../Feedback/FeedbackInboxPage';
import { useFeedbackInboxUnread, useFeedbackStatus } from '../../hooks/useFeedback';
import { useInboxFeed, useRefreshInbox } from '../../hooks/useInboxFeed';
import { useActivityStreamSubscription } from '../../contexts/ActivityStreamContext';
import { pluginPagePath, usePlugins, type PluginLink } from '../../plugins/PluginsContext';
import { parseBadgeCount, partitionPluginLinks } from '../../plugins/plugin-sidebar-placement';
import { NavTabCount } from '../shared/NavCount';
import { emptyText, inboxSections, itemOwner, itemQuestion, itemSubject, keepDashAttached, kindLabel, rowTitle, sentText, shortClock, type InboxSection, type InboxTab } from './inbox-view';
import { ProviderMark } from './ProviderMark';
import { InboxBody, openTarget, primaryAction, swipeActions, type InboxOutcome, type RunAction } from './InboxActions';
import { SwipeRow } from '../shared/SwipeRow';
import { InboxKindTile, inboxInk } from './InboxKindTile';
import { AnnotationsQueue } from '../Annotations/AnnotationsQueue';
import { Conversation, SyncControl, WorkingCard, workingWords } from './InboxThread';
import { useAnnotations } from '../Annotations/annotations-client';
import { useFeatureOn } from '../../contexts/PreferencesContext';
import { LeavingRow, useLeavingRows } from '../../hooks/useLeavingRows';
import { useDepthNavigation } from '../../utils/depth-morph';
import { runViewTransition } from '../../utils/view-transition';
import { clearDraft, pruneDrafts, readDraft, restoreDraft, type InboxDraft } from './inbox-drafts';
import { entryScroll, placeFromParams, placeParams, readSavedPlace, saveEntryScroll, savePlace, tabShowing, type InboxPlace } from './inbox-place';
import { DecisionCollection, DecisionsTab } from '../Decision/Collection/DecisionCollection';
import { inboxCounts } from '../Decision/Collection/collection';
import '../shared/stepped-list.css';

/** Session activity refetches the feed at most this often. */
const ACTIVITY_REFRESH_MS = 5_000;

const TABS: ReadonlyArray<{ id: InboxTab; label: string }> = [
  { id: 'priority', label: 'Priority' },
  { id: 'all', label: 'All' },
];

function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

/** The project a row belongs to, as Jobs names it where projects mix: its small mark and full name. */
function RowOwner({ item }: { item: InboxItem }): JSX.Element {
  // An outside source's item names what it is about; its section heading already names the source.
  if (item.section) return <span className="min-w-0 break-words text-fg-2/80" data-testid="inbox-row-subtitle">{item.subtitle ?? item.section.label}</span>;
  const owner = itemOwner(item);
  if (!owner) return <span className="min-w-0 break-words text-fg-2/80">{item.projectTitle}</span>;
  return (
    <span className="flex min-w-0 items-start gap-1.5 text-fg-2/80" data-testid="inbox-row-project">
      <span className="mt-[1px]"><ProjectMark seed={owner.id} kind={owner.kind} size={14} bare /></span>
      <span className="min-w-0 break-words">{owner.name}</span>
    </span>
  );
}

/**
 * One row, two lines as on Jobs: the kind as a tile, the question whole with a
 * fixed time on the right, then the project. The tile says the kind; the word
 * and the recommendation are in the card, not here.
 */
function Row({ item, selected, outcome, now, onSelect }: {
  item: InboxItem;
  selected: boolean;
  outcome: InboxOutcome | undefined;
  now: number;
  onSelect: () => void;
}): JSX.Element {
  const working = Boolean(item.working);
  const answered = outcome?.state === 'held' && !working;
  return (
    <button
      type="button"
      data-inbox-row={item.id}
      data-inbox-working={working || undefined}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      className={`stepped-row stepped-pad flex w-full min-w-0 items-start gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer ${
        selected ? '' : 'hover:bg-white/[0.035]'
      } ${answered ? 'opacity-50' : ''}`}
    >
      <InboxKindTile item={item} answered={answered} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline justify-between gap-3">
          <span className={`min-w-0 break-words text-[13.5px] leading-[19px] ${working ? 'text-fg-2' : 'font-medium text-fg'}`}>{keepDashAttached(rowTitle(item))}</span>
          <span className="shrink-0 text-[12px] leading-[19px] tabular-nums text-fg-3" data-testid="inbox-row-when">{shortClock(item.working?.since ?? item.since, now)}</span>
        </span>
        <span className="mt-[2px] flex min-w-0 text-[12px] leading-4">
          {working
            ? <span className="min-w-0 break-words text-fg-3">{workingWords(item)}</span>
            : <RowOwner item={item} />}
        </span>
      </span>
    </button>
  );
}

/** A row's page colour: the panel's translucent surface over the page, flattened so the row hides what is behind it. */
const ROW_BG = { '--tac-row-bg': 'color-mix(in srgb, var(--color-surface) 50%, var(--color-bg))' } as React.CSSProperties;

/**
 * A row that can be swiped: right parks it, left dismisses it, where its card
 * offers those. Either goes through the same held outcome as the card's own
 * buttons, and the row's place then says what was done, with Undo while it
 * can be taken back.
 */
function SwipeableRow({ item, outcome, run, onUndo, children }: {
  item: InboxItem;
  outcome: InboxOutcome | undefined;
  run: RunAction;
  onUndo: (item: InboxItem) => void;
  children: JSX.Element;
}): JSX.Element {
  const actions = outcome ? {} : swipeActions(item, run);
  const held = outcome?.state === 'held' ? outcome : null;
  const undo = usePress(() => onUndo(item));
  return (
    <SwipeRow
      right={actions.park && { label: 'Park', icon: <Clock3 size={17} strokeWidth={1.75} aria-hidden="true" />, run: actions.park }}
      left={actions.dismiss && { label: 'Dismiss', icon: <X size={17} strokeWidth={1.75} aria-hidden="true" />, danger: true, run: actions.dismiss }}
      held={held && (
        <div className="tac-swipe-held" data-testid="inbox-row-held">
          {held.label === 'Parked' ? <Clock3 size={15} className="shrink-0 text-fg-2" aria-hidden="true" /> : <X size={15} className="shrink-0 text-fg-2" aria-hidden="true" />}
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-medium leading-[19px] text-fg">{held.label}</span>
            <span className="mt-[2px] block break-words text-[12px] leading-4 text-fg-3">{keepDashAttached(rowTitle(item))}</span>
          </span>
          {held.undo && (
            <button type="button" {...undo} className="tac-press flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-accent cursor-pointer">
              <Undo2 size={14} aria-hidden="true" />Undo
            </button>
          )}
        </div>
      )}
    >
      {children}
    </SwipeRow>
  );
}

/**
 * The phone's detail view over the list. Dragging from its left edge carries
 * it with the finger and shows the list under it; let go past 40% of the
 * width, or with a flick, and it goes back. The drag starts 12px in from the
 * screen edge, which is left to the browser's own back swipe.
 */
function PhoneDetail({ onBack, children }: { onBack: () => void; children: JSX.Element }): JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const leaving = useRef(false);
  const place = (x: number) => frame.current?.style.setProperty('--tac-edge-x', `${x}px`);
  useDrag(frame, {
    axis: 'x',
    lock: 8,
    onStart: ({ x }) => {
      const left = frame.current?.getBoundingClientRect().left ?? 0;
      return !leaving.current && x - left >= EDGE_GUARD && x - left <= EDGE_GUARD + EDGE_BAND;
    },
    onArm: () => {
      const node = frame.current;
      if (!node) return;
      delete node.dataset.settle;
      node.dataset.moving = '';
      node.dataset.dragging = '';
    },
    onMove: ({ dx }) => place(dx >= 0 ? dx : -rubberBand(-dx, 24)),
    onEnd: ({ dx, vx, cancelled, armed }) => {
      const node = frame.current;
      if (!node || !armed) return;
      delete node.dataset.dragging;
      const back = !cancelled && vx > -0.1 && (vx > 0.45 || dx > node.offsetWidth * 0.4);
      if (!back) { place(0); return; }
      tick();
      leaving.current = true;
      node.dataset.settle = 'closed';
      place(node.offsetWidth + 16);
      window.setTimeout(onBack, 220);
    },
  });
  return (
    <div
      ref={frame}
      className="tac-edge absolute inset-0 z-20 flex min-h-0 flex-col overflow-y-auto bg-bg md:hidden"
      data-testid="inbox-phone-detail"
      data-morph-part="page"
      onTransitionEnd={(event) => {
        // Home again: the transform comes off, so the detail is an ordinary box for whatever it holds.
        const node = frame.current;
        if (node && event.target === node && !leaving.current && !('dragging' in node.dataset)) delete node.dataset.moving;
      }}
    >
      <button
        type="button"
        onClick={() => void runViewTransition('lattice-drill-out', onBack)}
        className="flex h-11 shrink-0 items-center gap-1.5 self-start px-4 text-[13.5px] text-fg-2 hover:text-fg cursor-pointer"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Inbox
      </button>
      {children}
    </div>
  );
}

/** The screen's first 12px belong to the browser's back swipe; the drag-back takes the 32px after them. */
const EDGE_GUARD = 12;
const EDGE_BAND = 32;

/**
 * Where an outside source's item comes from, in place of a project's top line:
 * the source's mark and name with a way out to it on the right, then what the
 * item is about and the pull request it concerns.
 */
function ProviderTopLine({ item }: { item: InboxItem }): JSX.Element {
  const source = item.section?.label ?? item.projectTitle;
  // The task leads, with the source it comes from under it. A working item's title is its task; a question's task is its subtitle.
  const task = item.section ? (item.working ? item.title : item.subtitle) || null : null;
  const label = task ?? source;
  const under = task ? source : item.subtitle ?? null;
  return (
    <section className="min-w-0" data-testid="inbox-provider-topline">
      <div className="flex min-w-0 items-start justify-between gap-4">
        <span className="flex min-w-0 items-start gap-2.5">
          {item.section?.icon && <ProviderMark icon={item.section.icon} src={item.section.iconUrl} size={20} />}
          <span className="min-w-0 break-words text-[14px] font-medium leading-5 text-fg md:text-[15px]">{label}</span>
        </span>
        {item.external && (
          <a
            href={item.external.url}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="inbox-external-link"
            className="inline-flex shrink-0 items-center gap-1 text-[12.5px] leading-5 !text-fg-3 !no-underline hover:!text-accent"
          >
            {item.external.label}<ArrowUpRight size={13} aria-hidden="true" />
          </a>
        )}
      </div>
      {(under || item.prLink) && (
        <div className={`mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] leading-5 text-fg-3 ${item.section?.icon ? 'pl-[30px]' : ''}`}>
          {under && <span className="min-w-0 break-words">{under}</span>}
          {item.prLink && (
            <a
              href={item.prLink.url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="inbox-pr-link"
              className="inline-flex items-center gap-1 !text-accent !no-underline hover:!text-fg"
            >
              <GitPullRequest size={13} aria-hidden="true" />
              <span>{item.prLink.label}</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </section>
  );
}

/** A section's heading, with its mark when it names a source: Lattice's for the user's projects, or the outside source's. */
function SectionHeading({ section, now, onChanged }: { section: InboxSection; now: number; onChanged: () => void }): JSX.Element {
  const plugin = section.items.find((item) => item.action?.kind === 'plugin')?.action;
  const pluginId = plugin?.kind === 'plugin' ? plugin.pluginId : undefined;
  return (
    <div className="flex items-start gap-2.5 px-1 pb-2.5" data-section={section.key}>
      {section.mark === 'lattice' && (
        <span className="mt-[2px] flex shrink-0 text-fg/90" data-section-mark="lattice"><SessionStateIcon state={{ kind: 'idle' }} variant="project" size={16} /></span>
      )}
      {section.mark === 'fleet' && <span className="mt-[2px]"><ProviderMark icon="fleet" src={section.markSrc} size={16} quiet /></span>}
      <h2 className="min-w-0 break-words text-[13.5px] font-semibold leading-5 text-fg">{section.heading}</h2>
      <span aria-hidden="true" className="mt-[10px] h-px min-w-6 flex-1 bg-line" />
      {section.syncedAt !== undefined && section.heading && <SyncControl label={section.heading} syncedAt={section.syncedAt} now={now} pluginId={pluginId} onChanged={onChanged} />}
    </div>
  );
}

/**
 * The selected item: its project in two lines on top, so the project stays in
 * view however tall the card is; then one card holding what it asks (kind and
 * when, the question, the reason it is pressing, then context, options and
 * reply); then, unboxed, what the project is for.
 */
function Detail({ item, outcome, run, onUndo, now }: {
  item: InboxItem;
  outcome: InboxOutcome | undefined;
  run: RunAction;
  onUndo: (item: InboxItem) => void;
  now: number;
}): JSX.Element {
  const navigate = useNavigate();
  const answered = outcome?.state === 'held';
  const heading = itemQuestion(item) ?? itemSubject(item);
  const owner = itemOwner(item);
  const context = item.projectContext;
  const thread = context?.thread ?? null;
  const threadSeq = item.action?.kind === 'decision' ? item.action.threadSeq ?? thread?.seq : thread?.seq;
  // The thread's summary is the project's shorthand; it shows only when the card says nothing of its own.
  const hasOwnContext = Boolean(item.context?.length || item.detail?.trim());
  const target = openTarget(item);
  const fromOutside = Boolean(item.section || item.external || item.prLink);
  const position = owner
    ? { id: owner.id, title: context?.title ?? owner.name, kind: owner.kind, track: context?.track, outcome: context?.outcome ?? null }
    : null;
  const card = (
      <section className="inbox-card rounded-[12px] border border-line bg-surface/60 px-4 py-4 shadow-[0_10px_28px_-18px_rgba(0,0,0,0.8)] md:px-5 md:py-5" data-testid="inbox-card">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <span className="inline-flex min-w-0 items-center gap-2.5 text-[13.5px] font-medium" style={{ color: inboxInk(item, answered) }} data-testid="inbox-card-kind">
            <InboxKindTile item={item} answered={answered} size={26} />
            <span className="min-w-0 break-words">{kindLabel(item)}</span>
          </span>
          <span className="text-[12.5px] tabular-nums text-fg-3">{sentText(item, now)}</span>
        </div>
        <h2 className="mt-2.5 break-words text-[19px] font-medium leading-[26px] text-fg">{keepDashAttached(heading)}</h2>
        {item.priorityReason && (
          <p className="mt-1.5 break-words text-[13.5px] leading-[1.55] text-fg-2" data-testid="inbox-priority-reason">{item.priorityReason}</p>
        )}
        <div className="mt-4"><InboxBody key={item.id} item={item} outcome={outcome} run={run} onUndo={onUndo} /></div>
      </section>
  );
  // An outside item with messages is a chat: it fills the pane, and the open question or the composer sits at its foot.
  if (fromOutside && (item.thread?.length || item.working)) {
    return (
      <Conversation
        item={item}
        now={now}
        top={<ProviderTopLine item={item} />}
        foot={item.working ? <WorkingCard item={item} outcome={outcome} run={run} now={now} /> : null}
      >
        {item.working ? null : card}
      </Conversation>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 pt-4 pb-12 md:px-8 md:pt-6" data-testid="inbox-detail">
      {fromOutside && <ProviderTopLine item={item} />}
      {position && (
        <ProjectTopLine
          project={position}
          workerId={item.conversationId && item.conversationId !== position.id ? item.conversationId : null}
          thread={threadSeq !== undefined && thread ? { seq: threadSeq, name: thread.name } : null}
          highlightSeq={threadSeq}
        />
      )}
      {card}
      {!owner && !fromOutside && (
        <button type="button" onClick={() => void navigate(target.to)} className="inline-flex items-center gap-1 self-start pt-1 text-[12.5px] text-fg-3 hover:text-accent cursor-pointer">
          {target.label}<ArrowUpRight size={13} aria-hidden="true" />
        </button>
      )}
      {position && <ProjectAbout project={position} summary={!hasOwnContext ? thread?.summary : null} />}
    </div>
  );
}

function inboxItemId(item: InboxItem): string {
  return item.id;
}

/** What an item's source last made of it; when this changes, the user's last action on it has landed. */
export function itemMark(item: InboxItem): string {
  return JSON.stringify([item.since, Boolean(item.working), item.thread?.length ?? 0, item.title]);
}

/** The list and detail for a loaded feed; the page wraps it with the header and data. */
export function InboxView({ feed, onChanged }: { feed: InboxFeedResponse; onChanged: () => void }): JSX.Element {
  const navigate = useNavigate();
  const depth = useDepthNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Where the user was: from the address when it names a place (Back, a link), else as they last left the Inbox.
  const [start] = useState(() => {
    const linked = placeFromParams(searchParams);
    // A linked item in the other tab opens that tab.
    if (linked?.item) return { place: { ...linked, tab: tabShowing(feed.items, linked.item, linked.tab) }, saved: false };
    return linked ? { place: linked, saved: false } : { place: readSavedPlace(), saved: true };
  });
  const [tab, setTabState] = useState<InboxTab>(start.place.tab);
  const [selectedId, setSelectedIdState] = useState<string | null>(start.place.item);
  // Phone: the item opened full width over the list.
  const [openId, setOpenIdState] = useState<string | null>(isDesktop() ? null : start.place.item);
  // A linked item the feed no longer has: nothing is selected in its place, and a line says why.
  const [missing, setMissing] = useState<string | null>(() => (!start.saved && start.place.item && !feed.items.some((item) => item.id === start.place.item) ? start.place.item : null));
  const [outcomes, setOutcomes] = useState<Record<string, InboxOutcome | undefined>>({});
  const listRef = useRef<HTMLDivElement | null>(null);
  const now = Date.now();

  const setTab = useCallback((next: InboxTab) => { setTabState(next); setMissing(null); }, []);
  const setSelectedId = useCallback((next: string | null) => { setSelectedIdState(next); setMissing(null); }, []);
  const setOpenId = useCallback((next: string | null) => { setOpenIdState(next); if (next) setSelectedIdState(next); setMissing(null); }, []);

  // An item the feed has dropped (answered and past its Undo window, archived, dealt with elsewhere)
  // stays in its panel while its row leaves; it is not selectable and not counted.
  const shown = useLeavingRows(null, feed.items, inboxItemId);
  const leaving = useMemo(() => new Map(shown.filter((row) => row.leavingSince !== null).map((row) => [row.id, row.leavingSince])), [shown]);
  const shownItems = useMemo(() => shown.map((row) => row.item), [shown]);
  const sections = useMemo(() => inboxSections(shownItems, tab), [shownItems, tab]);
  const rows = useMemo(() => sections.flatMap((section) => section.items).filter((item) => !leaving.has(item.id)), [sections, leaving]);
  // The selected item, else (when it has gone) the row now in its place, else the first.
  const lastIndex = useRef(0);
  const selectedRow = rows.find((item) => item.id === selectedId);
  const current = missing ? null : selectedRow ?? rows[Math.min(lastIndex.current, rows.length - 1)] ?? null;
  if (current) lastIndex.current = Math.max(0, rows.indexOf(current));
  const opened = openId ? feed.items.find((item) => item.id === openId) ?? null : null;

  // The place goes into the address, replacing it, so Back to the Inbox lands on it; and is kept for a later visit.
  // On a phone, opening an item from the list is a new history entry, so Back (or the edge swipe) returns to the list, as in Jobs.
  const place: InboxPlace = { tab, item: isDesktop() ? (missing ? null : current?.id ?? null) : opened?.id ?? null };
  const pushNext = useRef(false);
  const openedByPush = useRef(false);
  // The router hands out a new setter whenever the address changes; the place is written only when the place itself changes,
  // so an address change from outside (Back, a link) is not overwritten with the place it replaces.
  const setParams = useRef(setSearchParams);
  setParams.current = setSearchParams;
  useEffect(() => {
    savePlace(place);
    const push = pushNext.current;
    pushNext.current = false;
    setParams.current((prev) => {
      const next = placeParams(prev, place);
      return next.toString() === prev.toString() ? prev : next;
    }, { replace: !push });
  }, [place.tab, place.item]); // eslint-disable-line react-hooks/exhaustive-deps

  const openOnPhone = useCallback((id: string) => {
    pushNext.current = true;
    openedByPush.current = true;
    void runViewTransition('lattice-drill-in', () => setOpenId(id));
  }, [setOpenId]);
  const closeOnPhone = useCallback(() => {
    setOpenId(null);
    // Back past the entry the item opened in, so the list's entry is the one left.
    if (openedByPush.current) { openedByPush.current = false; void navigate(-1); }
  }, [setOpenId, navigate]);

  // The address changed from outside (Back, Forward, a link while the Inbox is open): the view follows it.
  const urlPlace = placeFromParams(searchParams) ?? { tab: 'priority' as InboxTab, item: null };
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (urlPlace.tab === place.tab && urlPlace.item === place.item) return;
    if (!urlPlace.item) {
      setTabState(urlPlace.tab);
      if (!isDesktop()) { setOpenIdState(null); openedByPush.current = false; }
      return;
    }
    setTabState(tabShowing(feed.items, urlPlace.item, urlPlace.tab));
    setSelectedIdState(urlPlace.item);
    if (!isDesktop()) setOpenIdState(urlPlace.item);
    setMissing(feed.items.some((item) => item.id === urlPlace.item) ? null : urlPlace.item);
  }, [urlPlace.tab, urlPlace.item]); // eslint-disable-line react-hooks/exhaustive-deps

  // The list's scroll comes back with its history entry, else as the user last left it.
  useLayoutEffect(() => {
    const top = entryScroll() ?? readSavedPlace().scroll;
    if (top !== undefined && listRef.current) listRef.current.scrollTop = top;
  }, []);
  const onListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    saveEntryScroll(event.currentTarget.scrollTop);
  }, []);

  // Unsent drafts go with the items the feed has dropped.
  useEffect(() => {
    pruneDrafts(new Set(feed.items.map((item) => item.id)));
  }, [feed.items]);

  // The draft each held answer carried, so a successful Undo can put it back.
  const sentDrafts = useRef(new Map<string, InboxDraft>());
  const latestItems = useRef(feed.items);
  latestItems.current = feed.items;
  const run: RunAction = useCallback(async (item, label, perform) => {
    try {
      const undo = await perform();
      // What was typed has gone with the answer; an Undo of this answer brings it back.
      const sent = readDraft(item);
      if (undo && sent) sentDrafts.current.set(item.id, sent);
      else sentDrafts.current.delete(item.id);
      clearDraft(item.id);
      setOutcomes((all) => ({ ...all, [item.id]: { state: 'held', label, undo, ...(undo ? {} : { mark: itemMark(item) }) } }));
      if (undo) {
        // A held reply goes after its Undo window; the feed drops the item then.
        setTimeout(onChanged, REPLY_HOLD_MS + 1_000);
      } else {
        // Nothing to take back, so the source has it now: read its new state at once.
        onChanged();
      }
      return true;
    } catch (err) {
      setOutcomes((all) => ({ ...all, [item.id]: { state: 'error', message: err instanceof Error ? err.message : String(err) } }));
      return false;
    }
  }, [onChanged]);

  // An item whose source moved it on (asked again, started working, took a note) drops the
  // outcome held for its old state, so a stable id never sticks on a stale confirmation.
  useEffect(() => {
    setOutcomes((all) => {
      let changed = false;
      const next = { ...all };
      for (const [id, outcome] of Object.entries(all)) {
        if (outcome?.state !== 'held' || outcome.mark === undefined) continue;
        const item = feed.items.find((candidate) => candidate.id === id);
        if (item && itemMark(item) === outcome.mark) continue;
        next[id] = undefined;
        changed = true;
      }
      return changed ? next : all;
    });
  }, [feed.items]);

  const undo = useCallback((item: InboxItem) => {
    const outcome = outcomes[item.id];
    if (outcome?.state !== 'held' || !outcome.undo) return;
    // The answer is shown as held until the Undo lands, so a failed Undo never reopens the reply box with the words it sent.
    outcome.undo().then(() => {
      const sent = sentDrafts.current.get(item.id);
      sentDrafts.current.delete(item.id);
      // Only onto the same request: an item that has since asked something else gets nothing back.
      if (sent) restoreDraft(latestItems.current.find((candidate) => candidate.id === item.id) ?? item, sent);
      setOutcomes((all) => ({ ...all, [item.id]: undefined }));
      onChanged();
    }, (err: unknown) => {
      sentDrafts.current.delete(item.id);
      setOutcomes((all) => ({ ...all, [item.id]: { state: 'error', message: `Undo failed: ${err instanceof Error ? err.message : String(err)}` } }));
    });
  }, [outcomes, onChanged]);

  const open = useCallback((item: InboxItem) => {
    if (item.href && item.action?.kind === 'open') window.open(item.href, '_blank', 'noreferrer');
    else if (item.href?.startsWith('/')) void navigate(item.href);
    else depth.openFrom(item.conversationId);
  }, [navigate, depth]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target) || !isDesktop()) return;
      // Enter on a button or link presses it: only from the list, or from nowhere, does it answer.
      // A held one is still opening this page.
      if (event.key === 'Enter' && event.repeat) return;
      const pressing = event.target instanceof Element ? event.target.closest('button, a[href], [role="dialog"]') : null;
      if (event.key === 'Enter' && pressing && !pressing.closest('[data-inbox-row]')) return;
      if (!rows.length) return;
      const at = Math.max(0, rows.findIndex((item) => item.id === current?.id));
      if (event.key === 'j' || event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedId(rows[Math.min(rows.length - 1, at + 1)].id);
      } else if (event.key === 'k' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedId(rows[Math.max(0, at - 1)].id);
      } else if (event.key === 'Enter' && current && !outcomes[current.id]) {
        const take = primaryAction(current, run, open);
        if (take) { event.preventDefault(); take(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, current, outcomes, run, open, setSelectedId]);

  useEffect(() => {
    if (current) listRef.current?.querySelector(`[data-inbox-row="${CSS.escape(current.id)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const tabClass = (on: boolean): string =>
    `relative flex items-center py-2.5 text-[13px] transition-colors cursor-pointer ${
      on ? 'font-medium text-fg after:absolute after:inset-x-0 after:-bottom-px after:h-[1.5px] after:bg-fg/80' : 'text-fg-3 hover:text-fg-2'
    }`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex w-full shrink-0 flex-col md:w-[410px] md:border-r md:border-line lg:w-[440px]">
        <div className="flex items-center gap-5 border-b border-line/60 px-[18px] md:px-[22px]" role="tablist" aria-label="Filter inbox">
          {TABS.map(({ id, label }) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={tabClass(tab === id)}>
              {label}
            </button>
          ))}
        </div>
        <div ref={listRef} onScroll={onListScroll} className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 md:px-4" data-testid="inbox-list">
          {missing && <div className="px-1 pt-4 text-[13px] text-fg-3" data-testid="inbox-missing">That request is no longer waiting</div>}
          {sections.length === 0 && <div className="px-1 py-4 text-[13.5px] text-fg-3">{emptyText(tab)}</div>}
          {sections.map((section) => (
            <section key={section.key} className={section.heading ? 'pt-5' : 'pt-4'}>
              {section.heading && <SectionHeading section={section} now={now} onChanged={onChanged} />}
              <div className="stepped-panel divide-y divide-line/60 overflow-hidden rounded-[12px] border border-line bg-surface/50" style={ROW_BG} data-panel={section.key}>
                {section.items.map((item) => (
                  <LeavingRow key={item.id} leavingSince={leaving.get(item.id) ?? null} gap={1}>
                    <SwipeableRow item={item} outcome={outcomes[item.id]} run={run} onUndo={undo}>
                      <Row
                        item={item}
                        now={now}
                        selected={item.id === current?.id}
                        outcome={outcomes[item.id]}
                        onSelect={() => {
                          setSelectedId(item.id);
                          // Phone: the item slides in over the list, and back out.
                          if (!isDesktop()) openOnPhone(item.id);
                        }}
                      />
                    </SwipeableRow>
                  </LeavingRow>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      {opened && (
        <PhoneDetail key={opened.id} onBack={closeOnPhone}>
          <Detail key={opened.id} item={opened} outcome={outcomes[opened.id]} run={run} onUndo={undo} now={now} />
        </PhoneDetail>
      )}
      <aside className="hidden min-w-0 flex-1 overflow-y-auto bg-bg-2/60 md:flex" aria-label="Inbox item">
        {current && <Detail key={current.id} item={current} outcome={outcomes[current.id]} run={run} onUndo={undo} now={now} />}
      </aside>
    </div>
  );
}

function PluginSectionTab({
  link,
  active,
  onSelect,
}: {
  link: PluginLink;
  active: boolean;
  onSelect: () => void;
}): JSX.Element {
  const badge = link.useBadge?.() ?? null;
  const count = parseBadgeCount(badge);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-testid={`inbox-section-${link.pluginId}`}
      onClick={onSelect}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] transition-colors cursor-pointer ${
        active ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface/60'
      }`}
    >
      <span>{link.label}</span>
      <NavTabCount n={count} />
    </button>
  );
}

export function InboxPage({ sidebarOpen, onToggleSidebar }: { sidebarOpen: boolean; onToggleSidebar: () => void }): JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isLoading, error, unavailable } = useInboxFeed();
  const refresh = useRefreshInbox();
  const lastActivityRefresh = useRef(0);
  const { links: pluginLinks, pages: pluginPages, ready: pluginsReady } = usePlugins();
  const inboxPlugins = useMemo(() => partitionPluginLinks(pluginLinks).inbox, [pluginLinks]);
  const feedbackInbox = useFeedbackStatus()?.inbox === true;
  const feedbackUnread = useFeedbackInboxUnread(feedbackInbox) ?? 0;

  const annotationsOn = useFeatureOn('screenAnnotations');
  const annotationsOpen = useAnnotations().data?.counts.open ?? 0;

  // A link to a question's item opens Decisions, which is where questions are listed.
  const requestedTab = searchParams.get('tab') ?? (searchParams.get('item')?.startsWith('decision:') ? 'decisions' : 'work');
  const counts = inboxCounts(data);
  const work = useMemo(() => data && { ...data, items: data.items.filter((item) => item.kind !== 'decision') }, [data]);
  const activePluginLink = inboxPlugins.find((link) => link.pluginId === requestedTab) ?? null;
  const activeSection: 'work' | 'feedback' | 'annotations' | string = requestedTab === 'decisions'
    ? 'decisions'
    : requestedTab === 'feedback' && feedbackInbox
    ? 'feedback'
    : requestedTab === 'annotations' && annotationsOn
      ? 'annotations'
      : activePluginLink
      ? activePluginLink.pluginId
      : 'work';

  const selectSection = useCallback((next: string) => {
    setSearchParams((prev) => {
      const updated = new URLSearchParams(prev);
      for (const key of ['topic', 'project', 'history']) updated.delete(key);
      if (updated.get('item')?.startsWith('decision:')) updated.delete('item');
      if (next === 'work') updated.delete('tab');
      else updated.set('tab', next);
      return updated;
    }, { replace: true });
  }, [setSearchParams]);

  useActivityStreamSubscription({ type: 'activity' }, () => {
    const at = Date.now();
    if (at - lastActivityRefresh.current < ACTIVITY_REFRESH_MS) return;
    lastActivityRefresh.current = at;
    refresh();
  });

  const status = unavailable
    ? 'Inbox needs a newer Lattice server'
    : error
      ? `Could not load the inbox: ${error instanceof Error ? error.message : String(error)}`
      : null;

  const activePluginPage = activePluginLink
    ? pluginPages.get(pluginPagePath(activePluginLink.pluginId, activePluginLink.path))
    : undefined;
  const ActivePluginComponent = activePluginPage?.component;

  return (
    <div className={`relative flex h-full min-w-0 flex-1 flex-col overflow-hidden ${sidebarOpen ? 'hidden md:flex' : ''}`} data-testid="inbox-page" data-morph-part="view">
      <div className="@container/header flex h-[52px] flex-shrink-0 items-center gap-1 border-b border-line bg-bg px-2 sm:gap-2.5 sm:px-4">
        {!sidebarOpen && (
          <>
            <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="flex h-10 w-10 items-center justify-center ui-icon-btn touch-manipulation sm:hidden">
              <OpenerIcon><PanelLeft size={20} /></OpenerIcon>
            </button>
            <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="hidden p-1.5 ui-icon-btn sm:block">
              <OpenerIcon><PanelLeft size={18} /></OpenerIcon>
            </button>
            <span className="hidden items-center gap-2 @min-[1040px]/header:flex" aria-label="Lattice">
              <LatticeLogo size={24} interactive={true} colorScheme="gradient" />
              <span className="wordmark text-[15px] text-white">lattice</span>
            </span>
            <SearchButton />
          </>
        )}
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Inbox sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'work'}
              data-testid="inbox-section-work"
              onClick={() => selectSection('work')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] transition-colors cursor-pointer ${
                activeSection === 'work' ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface/60'
              }`}
            >
              <span>Work</span>
              <NavTabCount n={counts.work} />
            </button>
            <DecisionsTab active={activeSection === 'decisions'} onClick={() => selectSection('decisions')} />
            {inboxPlugins.map((link) => (
              <ErrorBoundary key={`${link.pluginId}:${link.path}`} name={`inbox tab ${link.pluginId}`} fallback={null}>
                <PluginSectionTab
                  link={link}
                  active={activeSection === link.pluginId}
                  onSelect={() => selectSection(link.pluginId)}
                />
              </ErrorBoundary>
            ))}
            {annotationsOn && <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'annotations'}
              data-testid="inbox-section-annotations"
              onClick={() => selectSection('annotations')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] transition-colors cursor-pointer ${
                activeSection === 'annotations' ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface/60'
              }`}
            >
              <span>Annotations</span>
              <NavTabCount n={annotationsOpen} />
            </button>}
            {feedbackInbox && (
              <button
                type="button"
                role="tab"
                aria-selected={activeSection === 'feedback'}
                data-testid="inbox-section-feedback"
                onClick={() => selectSection('feedback')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] transition-colors cursor-pointer ${
                  activeSection === 'feedback' ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface/60'
                }`}
              >
                <span>Feedback</span>
                <NavTabCount n={feedbackUnread} />
              </button>
            )}
          </div>
          <BackTo />
      </div>
      {activeSection === 'decisions' ? (
        <DecisionCollection />
      ) : activeSection === 'work' ? (
        work && !unavailable
          ? <InboxView feed={work} onChanged={refresh} />
          : <div className="px-5 pt-3 text-[13.5px] text-fg-3">{isLoading ? '' : status ?? emptyText('all')}</div>
      ) : activeSection === 'feedback' ? (
        <FeedbackInboxBody />
      ) : activeSection === 'annotations' ? (
        <AnnotationsQueue />
      ) : (
        <div
          className="flex-1 overflow-y-auto"
          data-testid="plugin-page"
          data-lattice-plugin={activePluginLink?.pluginId}
        >
          {ActivePluginComponent ? (
            <ErrorBoundary name={`inbox plugin ${activePluginLink?.pluginId ?? activeSection}`}>
              <ActivePluginComponent />
            </ErrorBoundary>
          ) : pluginsReady ? (
            <p className="max-w-3xl mx-auto px-4 py-8 text-sm text-fg-3">This section is not available right now.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
