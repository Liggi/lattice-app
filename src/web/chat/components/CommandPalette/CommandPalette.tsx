/**
 * ⌘K / Ctrl+K: jump to any project, session, archived session or pull
 * request, or run one of the app's few actions. The provider owns the
 * shortcut and the open state, so the sidebar and the phone header can open
 * the same palette; archived sessions and the current project's pull requests
 * are only fetched once it opens.
 */

import { createContext, type JSX, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { Activity, Archive, ArrowRight, Bot, Box, CalendarCheck2, Boxes, CircleCheck, FileText, GitPullRequest, House, Image as ImageIcon, Inbox, PanelLeft, PanelRight, Pencil, Plus, Search, Settings, StickyNote, Bell, UserRound, X } from 'lucide-react';
import { hasDraft, leftAt } from '../../navigation/visits';
import { useConversations } from '../../contexts/ConversationsContext';
import { useArchivedSidebarSessions } from '../../hooks/useArchivedSidebarSessions';
import { usePlugins, pluginPagePath } from '../../plugins/PluginsContext';
import { resolvePluginSidebarSection } from '../../plugins/plugin-sidebar-placement';
import { useFeedbackStatus } from '../../hooks/useFeedback';
import { useFeatureOn } from '../../contexts/PreferencesContext';
import { useOpenSettings } from '../Settings/settings-route';
import { SessionStateIcon } from '../shared/session-state-icon/SessionStateIcon';
import { Kbd } from '../shared/StateGlyph';
import { conversationItem, conversationTitle, pastWorkItem, searchPalette, type PaletteItem, type PaletteScope, type PastWorkHit } from './command-palette-search';
import { KEYS, modifier, spendEnter, usePageParts } from '../../navigation/shortcuts';
import { conversationIn, useVisited } from '../../navigation/useWayBack';
import type { JobsFeedResponse } from '@/types/jobs';
import { GROUP_TITLES } from '../Decision/Collection/collection';
import { useInboxFeed } from '../../hooks/useInboxFeed';
import { useNotifications } from '../Notifications/NotificationsProvider';
import { whenLabel } from './command-palette-search';
import { messageHref } from '../ConversationView/message-jump';
import { jobHref } from '../Running/job-links';
import type { ProjectShipping } from '@/services/sessions/project-shipping';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import { usePixels } from '../../utils/pixels';
import { computeKeyboardInset } from '../../utils/annotation-viewport';

interface OpenWith { scope?: PaletteScope; /** Typed before it opened. */ typed?: string }
interface CommandPaletteApi {
  open: (how?: OpenWith) => void;
  close: () => void;
  isOpen: boolean;
}

const CommandPaletteContext = createContext<CommandPaletteApi>({ open: () => {}, close: () => {}, isOpen: false });

/** Opens the palette from a trigger (the sidebar's Search row, the phone header). */
export function useCommandPalette(): CommandPaletteApi {
  return useContext(CommandPaletteContext);
}

export function CommandPaletteProvider({ children }: { children: ReactNode }): JSX.Element {
  const [how, setHow] = useState<OpenWith | null>(null);
  const isOpen = how !== null;
  const openSettings = useOpenSettings();
  const returnFocus = useRef<HTMLElement | null>(null);
  const { close: closeTray } = useNotifications();

  const open = useCallback((next: OpenWith = {}) => {
    closeTray(false);
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setHow(next);
  }, [closeTray]);
  const close = useCallback((restoreFocus: boolean) => {
    setHow(null);
    const target = returnFocus.current;
    returnFocus.current = null;
    if (restoreFocus && target?.isConnected) requestAnimationFrame(() => target.focus());
  }, []);

  // Capture phase, so the shortcut still reaches us while the composer has focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      event.stopPropagation();
      if (isOpen) close(true);
      else open();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close, isOpen, open]);

  const api = useMemo(() => ({ open, close: () => close(false), isOpen }), [close, isOpen, open]);
  return (
    <CommandPaletteContext.Provider value={api}>
      {children}
      {how && <CommandPalette how={how} onClose={close} onOpenSettings={() => openSettings()} />}
    </CommandPaletteContext.Provider>
  );
}

interface PastWorkResponse {
  hits: PastWorkHit[];
  /** `behind`: conversations not yet indexed (-1 before the indexer has looked); null when no indexing is under way. */
  coverage: { behind: number; complete: boolean } | null;
  /** False while history search is off in Settings (absent from older servers, which always searched). */
  enabled?: boolean;
}

/** How long typing must pause before past work is searched: each keystroke would otherwise be a query. */
const PAST_WORK_DEBOUNCE_MS = 150;

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Past work matching the query, from the server's search index: nothing is
 * searched in the browser. Rows name the conversation the way the sidebar does.
 */
function usePastWork(query: string): { items: PaletteItem[]; pending: boolean; coverage: PastWorkResponse['coverage'] } {
  const q = useDebounced(query.trim(), PAST_WORK_DEBOUNCE_MS);
  // With history search off there is no past work to wait for: names and pages are matched here alone.
  const historySearch = useFeatureOn('historySearch');
  const enabled = historySearch && q.length >= 2;
  const { conversations } = useConversations();
  const { archivedSessions } = useArchivedSidebarSessions({ enabled: true });
  const { data, isFetching } = useQuery({
    queryKey: ['command-palette', 'past-work', q],
    queryFn: async ({ signal }): Promise<PastWorkResponse> => {
      const response = await fetch(`/api/search?${new URLSearchParams({ q, limit: '12' }).toString()}`, { signal });
      return response.ok ? response.json() as Promise<PastWorkResponse> : { hits: [], coverage: null };
    },
    enabled,
    // Never answered from an earlier search: a result hidden or deleted since must not come back.
    staleTime: 0,
    gcTime: 0,
  });
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const conversation of [...conversations, ...archivedSessions]) map.set(conversation.conversationId, conversationTitle(conversation));
    return map;
  }, [archivedSessions, conversations]);
  // Only hits for exactly what is typed now: while the next query waits on the
  // debounce or the server, the last one's hits are gone, so Enter cannot pick one.
  const current = query.trim() === q;
  const items = useMemo(
    () => (enabled && current && data ? data.hits.map((hit) => pastWorkItem(hit, names.get(hit.conversationId))) : []),
    [current, data, enabled, names],
  );
  const typing = historySearch && !current && query.trim().length >= 2;
  return { items, pending: typing || (enabled && isFetching), coverage: enabled ? data?.coverage ?? null : null };
}

const NEW = { project: '/new?coordinator=1&mode=bypassPermissions', session: '/new?mode=bypassPermissions' };

function usePaletteItems(): PaletteItem[] {
  const { conversations } = useConversations();
  const { links } = usePlugins();
  const feedbackInbox = useFeedbackStatus()?.inbox === true;
  const { archivedSessions } = useArchivedSidebarSessions({ enabled: true });
  const { pathname } = useLocation();
  const currentId = conversationIn(pathname);
  const parts = usePageParts();
  const pixels = usePixels();
  const current = conversations.find((conversation) => conversation.conversationId === currentId);
  const shippingId = current?.coordinator ? current.conversationId : null;
  const { data: shipping } = useQuery({
    queryKey: ['command-palette', 'shipping', shippingId],
    queryFn: async (): Promise<ProjectShipping | null> => {
      const response = await fetch(`/api/conv/${encodeURIComponent(shippingId!)}/shipping`);
      return response.ok ? response.json() as Promise<ProjectShipping> : null;
    },
    enabled: Boolean(shippingId),
    staleTime: 30_000,
  });
  // Running and recent jobs, as the Jobs page lists them, so a job can be found by its title.
  const { data: jobsFeed } = useQuery({
    queryKey: ['command-palette', 'jobs'],
    queryFn: async (): Promise<JobsFeedResponse | null> => {
      const response = await fetch('/api/jobs');
      return response.ok ? response.json() as Promise<JobsFeedResponse> : null;
    },
    staleTime: 15_000,
  });
  // Decisions waiting on you, from the same feed the Inbox shows; each opens its card there.
  const { data: inboxFeed } = useInboxFeed();
  const { show: showTray } = useNotifications();

  return useMemo(() => {
    // A worker a coordinator dispatched is reachable from its project, as in the sidebar.
    const ids = new Set(conversations.map((conversation) => conversation.conversationId));
    const live = conversations
      .filter((conversation) => !conversation.archived && !conversation.conversationId.startsWith('pending-'))
      .filter((conversation) => conversation.coordinator || !(conversation.pickedUpFrom && ids.has(conversation.pickedUpFrom)))
      .map((conversation) => conversationItem(conversation));
    // The workers of the project you are in, found once you type. Everyone else's are reached through their project.
    const home = conversations.find((conversation) => conversation.coordinator && (conversation.conversationId === currentId || conversation.conversationId === current?.pickedUpFrom));
    const workers = home ? conversations
      .filter((conversation) => conversation.pickedUpFrom === home.conversationId && !conversation.archived && !conversation.coordinator && conversation.conversationId !== currentId)
      .map((conversation) => conversationItem(conversation, false, home)) : [];
    const archived = archivedSessions.map((conversation) => conversationItem(conversation, true));
    const prs: PaletteItem[] = (shipping?.items ?? [])
      .filter((item) => item.href && item.stage !== 'closed')
      .map((item) => ({
        id: `pr:${item.key}`,
        group: 'Pull requests',
        kind: 'pr',
        title: item.title,
        subtitle: item.stageLabel,
        lastUsed: item.at,
        target: { type: 'external', href: item.href! },
      }));
    const pages: PaletteItem[] = links
      .filter((link) => resolvePluginSidebarSection(link) !== 'hidden')
      .map((link) => {
        const section = resolvePluginSidebarSection(link);
        return {
          id: `page:${link.pluginId}:${link.path}`,
          group: 'Go to',
          kind: 'page',
          title: link.label,
          // Home calls the Planner's page Today.
          ...(link.pluginId === 'commitments' && { keywords: 'today backlog commitments' }),
          target: {
            type: 'navigate',
            to: section === 'inbox' ? `/inbox?tab=${encodeURIComponent(link.pluginId)}` : pluginPagePath(link.pluginId, link.path),
          },
        };
      });
    if (feedbackInbox) {
      pages.push({
        id: 'page:feedback',
        group: 'Go to',
        kind: 'page',
        title: 'Feedback',
        target: { type: 'navigate', to: '/inbox?tab=feedback' },
      });
    }
    pages.push({ id: 'page:annotations', group: 'Go to', kind: 'page', title: 'Annotations', target: { type: 'navigate', to: '/inbox?tab=annotations' } });
    const { panel, sidebar } = parts;
    const goTo = (id: string, title: string, target: PaletteItem['target'], keywords?: string): PaletteItem => ({ id: `action:${id}`, group: 'Go to', kind: 'action', title, keywords, target });
    const actions: PaletteItem[] = [
      goTo('projects', 'All projects', { type: 'scope', scope: 'project' }),
      goTo('sessions', 'All sessions', { type: 'scope', scope: 'session' }),
      ...(pixels ? [goTo('home', 'Home', { type: 'navigate', to: '/' }, 'landscape map start')] : []),
      goTo('inbox', 'Notifications', { type: 'run', run: () => showTray('notifications') }, 'inbox decisions calls waiting priority messages'),
      ...pages,
      goTo('jobs', 'All jobs', { type: 'run', run: () => showTray('jobs') }, 'running background'),
      goTo('settings', 'Settings', { type: 'settings' }),
      ...(panel ? [{ id: 'action:panel', group: 'This page' as const, kind: 'action' as const, title: panel.open ? 'Hide the right panel' : 'Show the right panel', keywords: 'side panel right-hand sidebar workers outputs', keys: [modifier(), KEYS.panel], target: { type: 'run' as const, run: panel.toggle } }] : []),
      ...(sidebar ? [{ id: 'action:sidebar', group: 'This page' as const, kind: 'action' as const, title: sidebar.open ? 'Hide the sessions sidebar' : 'Show the sessions sidebar', keywords: 'left-hand menu', target: { type: 'run' as const, run: sidebar.toggle } }] : []),
      { id: 'action:new-project', group: 'New', kind: 'action', title: 'New project', target: { type: 'navigate', to: NEW.project } },
      { id: 'action:new-session', group: 'New', kind: 'action', title: 'New session', target: { type: 'navigate', to: NEW.session } },
    ];
    const jobs: PaletteItem[] = (jobsFeed?.jobs ?? []).map((job) => ({
      id: `job:${job.id}`,
      group: 'Jobs',
      kind: 'job',
      title: job.label,
      subtitle: [job.project?.name, job.stage ?? job.stateReason, job.state].filter(Boolean).join(' · '),
      keywords: [job.providerLabel, job.project?.name].filter(Boolean).join(' '),
      lastUsed: job.startedAt,
      target: { type: 'navigate', to: jobHref(job.id) },
    }));
    const waiting: PaletteItem[] = (inboxFeed?.decisions ?? [])
      .filter((record) => record.group !== 'review' && !record.held)
      .map((record) => ({
        id: `inbox:${record.topic}`,
        group: 'Inbox',
        kind: 'inbox',
        title: record.title,
        subtitle: [record.project.name, GROUP_TITLES[record.group]].join(' · '),
        keywords: [record.asked.question, record.asked.detail].filter(Boolean).join(' '),
        lastUsed: record.since,
        target: { type: 'navigate', to: `/c/${record.conversationId}` },
      }));
    return [...live, ...workers, ...waiting, ...prs, ...jobs, ...actions, ...archived];
  }, [archivedSessions, conversations, current, currentId, parts, feedbackInbox, inboxFeed, jobsFeed, links, pixels, shipping, showTray]);
}

const ACTION_ICONS: Record<string, typeof Plus> = {
  home: House, inbox: Bell, jobs: Activity, settings: Settings, projects: Boxes, sessions: Box, panel: PanelRight, sidebar: PanelLeft, everything: Search,
};
function ActionIcon({ id, className }: { id: string; className: string }): JSX.Element {
  const Icon = ACTION_ICONS[id.replace('action:', '')] ?? Plus;
  return <Icon size={15} className={className} />;
}

function ItemIcon({ item }: { item: PaletteItem }): JSX.Element {
  const tone = 'text-fg-3';
  switch (item.kind) {
    case 'project':
      return <span className={tone}><SessionStateIcon state={{ kind: 'idle' }} variant="project" size={17} /></span>;
    case 'worker':
      return <UserRound size={15} className={tone} />;
    case 'session':
      return <span className={tone}><SessionStateIcon state={{ kind: 'idle' }} variant="session" size={17} /></span>;
    case 'archived':
      return <Archive size={15} className={tone} />;
    case 'pr':
      return <GitPullRequest size={15} className={tone} />;
    case 'page':
      return item.id.startsWith('page:commitments:') ? <CalendarCheck2 size={15} className={tone} /> : <ArrowRight size={15} className={tone} />;
    case 'action':
      return <ActionIcon id={item.id} className={tone} />;
    case 'job':
      return <Activity size={15} className={tone} />;
    case 'inbox':
      return <Inbox size={15} className={tone} />;
    case 'hit':
      if (item.hit?.caption) return <ImageIcon size={15} className={tone} />;
      switch (item.hit?.kind) {
        case 'decision': return <CircleCheck size={15} className={tone} />;
        case 'finding': return <StickyNote size={15} className={tone} />;
        case 'report': return <FileText size={15} className={tone} />;
        case 'message': return <UserRound size={15} className={tone} />;
        default: return <Bot size={15} className={tone} />;
      }
  }
}

interface NoteResponse {
  conversationId: string;
  seq: number;
  kind: 'decision' | 'finding';
  noteKind: string;
  at: number;
  name: string | null;
  label: string | null;
  text: string | null;
  nextAction: string | null;
  context: { messageId: string; seq: number } | null;
}

/** What a note records, in words: the project record's own kinds, named for the reader. */
const NOTE_KIND: Record<string, string> = {
  decision: 'Decision', update: 'Update', open: 'Opened', close: 'Closed', park: 'Parked', unpark: 'Brought back',
  outcome: 'Outcome', story: 'Where it stood', now: 'Now', priority: 'Priority', rank: 'Ranking', retire: 'Retired', accounting: 'Accounting',
};

/**
 * A project decision or finding, whole: what the record says, read from the
 * note itself, then (labelled apart) the project it belongs to and the
 * conversation at the time, which are context and not the note.
 */
function NoteDetail({ note, onOpen, onBack }: { note: { conversationId: string; seq: number; where: string }; onOpen: (to: string) => void; onBack: () => void }): JSX.Element {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['command-palette', 'note', note.conversationId, note.seq],
    queryFn: async (): Promise<NoteResponse> => {
      const response = await fetch(`/api/search/note/${encodeURIComponent(note.conversationId)}/${note.seq}`);
      if (!response.ok) throw new Error(response.status === 503 ? 'unavailable' : 'gone');
      return response.json() as Promise<NoteResponse>;
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const firstAction = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (data) firstAction.current?.focus(); }, [data]);
  const project = `/c/${encodeURIComponent(note.conversationId)}`;
  return (
    <div
      className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4"
      data-testid="palette-note"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack(); } }}
    >
      <button type="button" onClick={onBack} className="self-start text-[13px] text-fg-3 hover:text-fg-2">← Results</button>
      {isLoading && <div className="text-[14px] text-fg-3">Loading…</div>}
      {isError && (
        <div className="text-[14px] text-fg-3">
          {error.message === 'unavailable' ? 'Search is not available right now.' : 'That note is no longer available.'}
        </div>
      )}
      {data && (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-[12.5px] text-fg-3">
              <span>{NOTE_KIND[data.noteKind] ?? 'Project note'}</span>
              <span className="tabular-nums">{whenLabel(data.at)}</span>
            </div>
            {(data.name || data.label) && <div className="break-words text-[15px] text-fg">{data.name ?? data.label}</div>}
            {data.text && <div className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-fg-2">{data.text}</div>}
            {data.nextAction && <div className="break-words text-[13.5px] text-fg-2"><span className="text-fg-3">Next: </span>{data.nextAction}</div>}
          </div>
          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <div className="text-[12.5px] text-fg-3">Recorded in {note.where}</div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button ref={firstAction} type="button" onClick={() => onOpen(project)} className="rounded-md border border-line-2 px-3 py-1.5 text-[13.5px] text-fg-2 hover:text-fg focus-visible:text-fg">Open project</button>
              {data.context && (
                <button type="button" onClick={() => onOpen(messageHref(data.conversationId, data.context!))} className="rounded-md border border-line-2 px-3 py-1.5 text-[13.5px] text-fg-2 hover:text-fg focus-visible:text-fg">Conversation at that time</button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function NewButton({ scope, onClick }: { scope: PaletteScope; onClick: () => void }): JSX.Element {
  return <button type="button" onClick={onClick} className="-my-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-fg-2 hover:bg-surface-2 hover:text-fg cursor-pointer"><Plus size={13} aria-hidden />New {scope}</button>;
}

/** The excerpt with the matched words picked out in the full text colour. */
function Excerpt({ text }: { text: string }): JSX.Element {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/);
  return (
    <>
      {parts.map((part, i) => part.startsWith('\u0001')
        ? <span key={i} className="font-medium text-fg">{part.slice(1, -1)}</span>
        : <span key={i}>{part}</span>)}
    </>
  );
}

/** Whether the palette opens from the thumb: on a phone-width screen, as the rest of the app splits it. */
function fromTheThumb(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;
}

/**
 * The palette. One highlight is shared by every row and travels between them
 * instead of each row painting its own. On a phone it opens from the thumb:
 * the field sits at the bottom, just above the keyboard, and the list reads
 * upward from it, so the best match is the row nearest the field.
 */
function CommandPalette({ how, onClose, onOpenSettings }: { how: OpenWith; onClose: (restoreFocus: boolean) => void; onOpenSettings: () => void }): JSX.Element {
  const navigate = useNavigate();
  const items = usePaletteItems();
  const [query, setQuery] = useState(how.typed ?? '');
  const [scope, setScope] = useState<PaletteScope | null>(how.scope ?? null);
  const [cursor, setCursor] = useState(0);
  // A decision or finding chosen from past work, shown whole in place of the list.
  const [note, setNote] = useState<{ conversationId: string; seq: number; where: string } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const pastWork = usePastWork(query);
  const visitedConversations = useVisited();
  const { conversations } = useConversations();
  const here = conversationIn(useLocation().pathname);
  const visited = useMemo(() => visitedConversations.map((conversation, n) => ({
    ...conversationItem(conversation, false, conversation.coordinator ? undefined : conversations.find((other) => other.coordinator && other.conversationId === conversation.pickedUpFrom)),
    passage: leftAt(conversation.conversationId).reading?.passage,
    draft: hasDraft(conversation.conversationId),
    ...(n === 0 && { keys: [modifier(), KEYS.back] }),
  })), [conversations, visitedConversations]);
  const results = useMemo(
    () => searchPalette(items, query, pastWork.items, { visited, here: here && `conv:${here}`, scope }),
    [here, items, pastWork.items, query, scope, visited],
  );
  // A quiet line under the results: still searching, or older history not indexed yet.
  const searching = !scope && query.trim().length >= 2;
  const pastWorkNote = !searching ? null
    : pastWork.pending && pastWork.items.length === 0 ? 'Searching past work…'
    : pastWork.coverage && !pastWork.coverage.complete ? 'Indexing older history'
    : null;
  const active = Math.min(cursor, Math.max(0, results.length - 1));
  const thumb = useMemo(fromTheThumb, []);
  const viewport = useVisualViewport();
  const keyboard = computeKeyboardInset(viewport.layoutHeight, viewport);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-palette-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // The highlight is laid over the active row. Between rows of one list it travels; onto a new list it is simply there.
  const shownFor = useRef<PaletteItem[] | null>(null);
  useLayoutEffect(() => {
    const bar = highlightRef.current;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-palette-index="${active}"]`);
    if (!bar) return;
    if (!row) { delete bar.dataset.on; return; }
    const jump = shownFor.current !== results;
    shownFor.current = results;
    if (jump) bar.dataset.jump = '';
    bar.style.setProperty('--tac-hi-y', `${row.offsetTop}px`);
    bar.style.setProperty('--tac-hi-h', `${row.offsetHeight}px`);
    bar.dataset.on = '';
    if (jump) { void bar.offsetHeight; delete bar.dataset.jump; }
  }, [active, results, thumb]);

  const goNew = (kind: PaletteScope) => { onClose(false); void navigate(NEW[kind]); };
  const choose = (item: PaletteItem | undefined, byKey: boolean) => {
    if (!item) return;
    if (item.target.type === 'scope') { setScope(item.target.scope); if (item.target.scope) setQuery(''); setCursor(0); inputRef.current?.focus(); return; }
    if (byKey) spendEnter();
    if (item.target.type === 'run') { onClose(true); item.target.run(); return; }
    if (item.target.type === 'navigate') {
      onClose(false);
      void navigate(item.target.to);
    } else if (item.target.type === 'external') {
      window.open(item.target.href, '_blank', 'noopener,noreferrer');
      onClose(true);
    } else if (item.target.type === 'note') {
      setNote({ conversationId: item.target.conversationId, seq: item.target.seq, where: item.hit?.where ?? '' });
    } else {
      onClose(false);
      onOpenSettings();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (note) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setNote(null); }
      return;
    }
    // From the thumb the list reads upward, so Up moves away from the field, to the next match.
    const down = thumb ? -1 : 1;
    const move = (by: number) => setCursor(Math.max(0, Math.min(results.length - 1, active + by)));
    if (event.key === 'ArrowDown') { event.preventDefault(); move(down); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(-down); }
    else if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); if (!event.repeat) choose(results[active], true); }
    else if (event.key === 'Backspace' && scope && !query) { event.preventDefault(); setScope(null); setCursor(0); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(true); }
  };

  return (
    <div
      className={`fixed inset-0 z-[200] flex justify-center bg-black/55 px-3 ${thumb ? 'items-end' : 'pt-3 md:pt-[14vh]'}`}
      // From the thumb: above the keyboard while it is up, and above the home indicator when it is not.
      style={thumb ? { paddingBottom: keyboard > 0 ? keyboard + 8 : 'calc(var(--app-safe-area-bottom, 0px) + 12px)' } : undefined}
      onMouseDown={() => onClose(true)}
      data-testid="command-palette-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        data-testid="command-palette"
        data-anchor={thumb ? 'bottom' : 'top'}
        onMouseDown={(event) => event.stopPropagation()}
        className={`flex h-fit w-full max-w-[600px] overflow-hidden rounded-xl border border-line-2 bg-surface shadow-[0_24px_80px_rgba(0,0,0,0.55)] ${thumb ? 'flex-col-reverse' : 'max-h-[min(76vh,640px)] flex-col'}`}
        // From the thumb it may fill what the keyboard leaves, less the status bar and a margin.
        style={thumb ? { maxHeight: `calc(${Math.round(viewport.height)}px - var(--app-safe-area-top, 0px) - 28px)` } : undefined}
      >
        <div className={`flex h-[54px] shrink-0 items-center gap-3 px-4 ${thumb ? 'border-t border-line' : 'border-b border-line'}`}>
          {scope && (
            <button type="button" onClick={() => { setScope(null); setCursor(0); inputRef.current?.focus(); }} aria-label={`${scope === 'project' ? 'Projects' : 'Sessions'} only. Search everything instead`} className="flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-surface-2 px-2 text-[13px] text-fg-2 hover:text-fg cursor-pointer">
              {scope === 'project' ? 'Projects' : 'Sessions'}<X size={12} aria-hidden />
            </button>
          )}
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setCursor(0); setNote(null); }}
            onKeyDown={onKeyDown}
            placeholder={scope ? `Find a ${scope}…` : 'Jump to anything, or search past work…'}
            aria-label="Search projects, sessions, jobs and past work"
            aria-activedescendant={results[active] ? `palette-row-${active}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-[15.5px] text-fg placeholder:text-fg-3 outline-none"
          />
          <button type="button" onClick={() => onClose(true)} aria-label="Close" className="hidden shrink-0 md:inline-flex"><Kbd>Esc</Kbd></button>
          <button type="button" onClick={() => onClose(true)} className="shrink-0 text-[14px] text-fg-2 md:hidden">Close</button>
        </div>
        {note && <NoteDetail note={note} onOpen={(to) => { onClose(false); void navigate(to); }} onBack={() => setNote(null)} />}
        <div ref={listRef} role="listbox" hidden={note !== null} className={`tac-palette-list flex overflow-y-auto overscroll-contain p-2 ${thumb ? 'flex-col-reverse' : 'flex-col'}`}>
          <div ref={highlightRef} className="tac-palette-hi" aria-hidden="true" />
          {(scope ? results.every((item) => item.group === 'Search everything') : results.length === 0 && !pastWork.pending) && <div className="px-3 py-6 text-[14px] text-fg-3">No match for “{query.trim()}”</div>}
          {results.map((item, index) => {
            // A group's name sits above its rows either way; read upward, that is on the group's last row.
            const edge = thumb ? results[index + 1] : results[index - 1];
            const head = edge?.group !== item.group ? item.group : null;
            const topmost = thumb ? index === results.length - 1 : index === 0;
            const on = index === active;
            return (
              <div key={`${item.group}:${item.id}`} className="shrink-0">
                {head && head !== 'Search everything' && (
                  <div className={`flex items-center justify-between px-3 pb-1.5 text-[12.5px] text-fg-3 ${topmost ? 'pt-1.5' : 'pt-4'}`}>
                    {head}
                    {scope && <NewButton scope={scope} onClick={() => goNew(scope)} />}
                  </div>
                )}
                <button
                  type="button"
                  id={`palette-row-${index}`}
                  role="option"
                  aria-selected={on}
                  data-palette-index={index}
                  data-palette-kind={item.kind}
                  // A resting mouse must not take the highlight back when the list scrolls under it: only a real move does.
                  onPointerMove={(event) => { if (event.pointerType === 'mouse' && !on) setCursor(index); }}
                  onClick={(event) => choose(item, event.detail === 0)}
                  className={`relative z-[1] flex w-full gap-3 rounded-lg px-3 text-left ${item.hit ? 'items-start py-2.5' : on && item.subtitle ? 'items-center py-2' : 'items-center min-h-[40px] py-2'}`}
                >
                  <span className="flex w-[18px] shrink-0 justify-center"><ItemIcon item={item} /></span>
                  {item.hit ? (
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[14px] leading-snug text-fg-2"><Excerpt text={item.hit.excerpt} /></span>
                      <span className="flex items-baseline gap-3 pt-1 text-[12px] text-fg-3">
                        <span className="flex min-w-0 flex-1 items-center gap-1.5 break-words">
                          {item.hit.archived && <Archive size={11} className="shrink-0" aria-label="Archived" />}
                          <span className="min-w-0 break-words">{item.hit.where}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">{item.hit.when}</span>
                      </span>
                    </span>
                  ) : (
                    <span className="min-w-0 flex-1">
                      <span className={`block break-words text-[14.5px] leading-snug ${on ? 'text-fg' : 'text-fg-2'}`}>{item.title}</span>
                      {item.where && <span className="block break-words pt-0.5 text-[12px] text-fg-3 md:hidden">{item.where}</span>}
                      {item.passage && <span className="block break-words pt-0.5 text-[12.5px] leading-snug text-fg-3">{item.passage}</span>}
                      {on && item.subtitle && <span className="block break-words pt-0.5 text-[12px] text-fg-3">{item.subtitle}</span>}
                    </span>
                  )}
                  {item.draft && <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-fg-2"><Pencil size={12} aria-hidden />Draft</span>}
                  {item.where && <span className="hidden max-w-[42%] shrink-0 break-words text-right text-[12.5px] text-fg-3 md:block">{item.where}</span>}
                  {item.ago && !item.keys && item.kind !== 'archived' && <span className="w-8 shrink-0 text-right text-[12.5px] tabular-nums text-fg-3">{item.ago}</span>}
                  {item.keys && <span className="hidden shrink-0 gap-1 md:flex">{item.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</span>}
                  {on && !item.keys && !item.hit && !item.where && <span className="hidden shrink-0 md:inline-flex"><Kbd>↵</Kbd></span>}
                </button>
              </div>
            );
          })}
          {pastWorkNote && <div className="shrink-0 px-3 pb-1.5 pt-3 text-[12.5px] text-fg-3" role="status">{pastWorkNote}</div>}
        </div>
      </div>
    </div>
  );
}
