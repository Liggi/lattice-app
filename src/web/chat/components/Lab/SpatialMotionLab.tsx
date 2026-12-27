/**
 * `/lab/spatial-motion`: the real thread, queue, job strip, worker rows, top
 * bar and Inbox on fixture data, to try the movement between them without a
 * session. A project view and a worker view sit on two paths so opening a
 * worker and going back are real navigations.
 *
 * Fixture data only. No session is read or written by this page.
 */

import React, { type JSX, useMemo, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';
import type { CollapsedGroupData } from '@liggi/agent-ui-toolkit';
import type { ChatMessage } from '../../types';
import type { PendingInput, RenderItem } from '../../hooks/useHarnessSession';
import type { JobProgress } from '@/services/sessions/job-progress';
import type { InboxFeedResponse, InboxItem } from '@/types/inbox-feed';
import type { WorkerCardState } from '@/types/worker-events';
import { ConversationHeader } from '../ConversationHeader/ConversationHeader';
import { MessageList } from '../MessageList/MessageList';
import { QueuedMessages } from '../ConversationView/QueuedMessages';
import { JobsStrip } from '../ConversationView/RunningJobsStrip';
import { WorkerRow } from '../InsightsPanel/WorkersSection';
import { InboxView } from '../Inbox/InboxPage';
import { WorkersByIdContext } from '../shared/session-state-icon/worker-glyph';
import { LeavingRow, useLeavingRows } from '../../hooks/useLeavingRows';
import { SessionPathContext, useDepthNavigation } from '../../utils/depth-morph';

const BASE = '/lab/spatial-motion';
const PROJECT = 'lab-project';
const NOW = Date.now();
const MIN = 60_000;

function labPath(sessionId: string): string {
  return sessionId === PROJECT ? BASE : `${BASE}/w/${sessionId}`;
}

// ---- Fixtures ----

interface LabWorker { id: string; task: string; model: string; phase: WorkerCardState['phase']; runtime: WorkerCardState['runtime']; question?: string }

const WORKERS: LabWorker[] = [
  { id: 'lab-w-reload', task: 'Reload the page mid-turn with two messages queued and say whether both are delivered once, in order', model: 'claude-fable-5-2', phase: 'working', runtime: 'working' },
  { id: 'lab-w-phone', task: 'Queue height on a phone', model: 'claude-opus-5-5', phase: 'asked', runtime: 'idle', question: 'One 200-word message fills the whole 30% on its own. Should a single long message be capped lower than a stack of short ones?' },
  { id: 'lab-w-peel', task: 'Prototype a delivered message travelling from the queue into its place in the thread, including when the thread is scrolled up', model: 'claude-sonnet-5-5', phase: 'reported', runtime: 'idle' },
];

function workerCard(worker: LabWorker): WorkerCardState {
  return {
    worker: worker.id, provider: 'claude', model: worker.model, task: worker.task, thread: null,
    startedAt: NOW - 47 * MIN, phase: worker.phase, question: worker.question ?? null, since: NOW - 6 * MIN,
    contextTokens: null, archived: false, reportReached: true, runtime: worker.runtime, activity: null,
  } as WorkerCardState;
}

let stamp = 0;
function at(): string {
  stamp += 1;
  return new Date(NOW - (200 - stamp) * MIN).toISOString();
}

function said(id: string, type: 'user' | 'assistant', content: string): ChatMessage {
  return { id, messageId: id, type, content, timestamp: at(), provider: 'claude' } as ChatMessage;
}

function workerEvent(id: string, event: NonNullable<ChatMessage['workerEvent']>): ChatMessage {
  return { id, messageId: id, type: 'system', content: '', timestamp: at(), systemSubtype: 'worker', workerEvent: event } as ChatMessage;
}

function group(id: string, summary: string, calls: Array<[CollapsedGroupData['toolCalls'][number]['tool'], string, string]>): RenderItem {
  return {
    kind: 'group',
    temporalState: 'historical',
    group: { id, summary, timestamp: at(), toolCalls: calls.map(([tool, input, resultContent]) => ({ tool, input, resultContent, status: 'success' as const })) },
  };
}

const FILE = Array.from({ length: 60 }, (_, i) => `${i + 1}\texport const line${i + 1} = ${i * 7}; // queue fixture line ${i + 1}`).join('\n');

const LONG_REPORT = [
  'Both queued messages survived a reload mid-turn and were delivered in the order sent.',
  '',
  'I reloaded three times at different points in the turn. The third reload landed while the first message was being handed over, and it was not delivered twice.',
  '',
  '**What I did not check:** a reload while the session is compacting. That path rebuilds the pending list from the event log and I have no fixture for it yet.',
  '',
  '1. `test/unit/pending-inputs.test.ts` gained three cases: survive a reload, keep the order, no double delivery mid-handover.',
  '2. `useHarnessSession.ts` now reads the pending list after the replay settles rather than during it.',
  '3. The compaction case is written as a skipped test with the reason in its name.',
  '',
  'Next I would add the compaction fixture, then look at why the queue redraws on every stream frame, which is unrelated but showed up in the profiler while I was here.',
].join('\n');

function projectThread(): { messages: ChatMessage[]; items: RenderItem[] } {
  stamp = 0;
  const items: RenderItem[] = [];
  const say = (message: ChatMessage) => items.push({ kind: 'message', message });
  say(said('h-1', 'user', 'Queued messages vanish from above the composer and pop into the thread somewhere else. Can you look at why that reads as a glitch, and get the phone layout checked at the same time? It was covering half the conversation on mine last time and I could not see what the session was doing.'));
  say(said('h-2', 'assistant', 'The queue and the thread are two separate lists. When the session takes a message the queue drops it and the thread mounts a new one in the same frame, so nothing connects the two. I am putting three workers on it.'));
  for (const worker of WORKERS) {
    say(workerEvent(`h-s-${worker.id}`, { type: 'worker:started', data: { worker: worker.id, provider: 'claude', model: worker.model, task: worker.task } }));
  }
  items.push(group('g-read', 'Read 3 files', [
    ['read', 'src/web/chat/components/ConversationView/QueuedMessages.tsx', FILE],
    ['read', 'src/web/chat/hooks/useHarnessSession.ts', FILE],
    ['grep', 'pendingMessages', 'src/web/chat/hooks/useHarnessSession.ts:142\nsrc/web/chat/components/ConversationView/ConversationView.tsx:1626'],
  ]));
  say(said('h-3', 'assistant', 'The queue reads from pendingInputs and the thread from messages. A delivered message leaves one and joins the other in the same render, which is why it pops.'));
  items.push({
    kind: 'folded', id: 'f-1', summary: 'Checked the reload path and ran the typecheck', latestHint: null, temporalState: 'historical',
    items: [
      group('g-inner', 'Read 2 files', [['read', 'src/web/chat/components/MessageList/MessageList.tsx', FILE], ['read', 'src/web/chat/components/MessageList/use-message-animation.ts', FILE]]),
      { kind: 'message', message: said('h-4', 'assistant', 'Typecheck is clean across the harness, the toolkit and the web app: 318 files, no errors.') },
    ],
  });
  say(workerEvent('h-a-1', { type: 'worker:answered', data: { worker: 'lab-w-phone', text: 'Cap a single message at the same 30% as a stack. It scrolls inside itself either way, and one rule is easier to hold than two.\n\nIf the fade at the edges turns out not to be enough of a cue, come back with a screenshot and we will look again.', summary: 'Keep one 30% cap for a long message and a stack alike', question: 'Should a single long message be capped lower than a stack of short ones?', passedOn: false } }));
  say(workerEvent('h-r-1', {
    type: 'worker:reported',
    data: { worker: 'lab-w-peel', model: 'claude-sonnet-5-5', text: LONG_REPORT },
    reportSummary: { worker: 'lab-w-peel', reportSeq: 41, title: 'Delivery animation prototyped', text: 'The queued bubble is measured, the thread message mounts, and one springs into the other.\nNothing else on screen moves.\nScrolled up, the message is delivered without the animation.', model: 'claude-sonnet-5-5' },
  }));
  say(said('h-5', 'assistant', 'The delivery animation has reported. The reload test is still running and the phone check has its answer.'));
  say(workerEvent('h-r-2', { type: 'worker:reported', data: { worker: 'lab-w-reload', model: 'claude-fable-5-2', text: LONG_REPORT } }));
  items.push(group('g-edit', 'Read 1 file', [['read', 'test/unit/pending-inputs.test.ts', FILE]]));
  say(said('h-6', 'assistant', 'Reload is covered except during compaction. Anything you send before I reach a turn boundary waits above the composer.'));
  const messages = items.flatMap((item) => (item.kind === 'message' ? [item.message] : []));
  return { messages, items };
}

function workerThread(worker: LabWorker): ChatMessage[] {
  stamp = 100;
  return [
    said(`h-${worker.id}-1`, 'user', worker.task),
    said(`h-${worker.id}-2`, 'assistant', 'Both messages survived three reloads and arrived in the order sent.'),
    said(`h-${worker.id}-3`, 'assistant', 'I am now reloading during compaction, which rebuilds the pending list from the event log.'),
  ];
}

let seq = 900;
function queued(text: string, sender?: string): PendingInput {
  seq += 1;
  return {
    inputEvent: { sessionId: PROJECT, runId: PROJECT, seq, type: 'input:sent', timestamp: Date.now(), data: {} } as PendingInput['inputEvent'],
    text,
    undeliverable: null,
    ...(sender ? { attribution: { sender, passedOn: false } } : {}),
  };
}

const QUEUE_TEXTS = [
  'Hold off on the restart until the search worker reports.',
  'Also check the phone width before you commit, the queue was covering half the conversation on mine last time.',
  'The release branch moved; rebase before you run the typecheck.',
];

function job(label: string, done: number, total: number, over: Partial<JobProgress> = {}): JobProgress {
  return { session: PROJECT, label, done, total, startedAt: Date.now() - 4 * MIN, startDone: 0, reportedAt: Date.now(), movedAt: Date.now() - 5_000, ...over };
}

// ---- Views ----

const BAR_BUTTON = 'rounded-md border border-line px-2 py-1 text-xs text-fg-2 hover:text-fg hover:bg-surface cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

function LabBar({ children }: { children?: React.ReactNode }): JSX.Element {
  return (
    <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-line bg-bg-2 px-4 py-2" data-testid="lab-bar">
      <span className="text-xs text-fg-3">Sample data, no real session</span>
      <Link to={BASE} className="text-xs text-fg-2 hover:text-fg">Project</Link>
      <Link to={`${BASE}/inbox`} className="text-xs text-fg-2 hover:text-fg">Inbox</Link>
      <Link to={`${BASE}/rows`} className="text-xs text-fg-2 hover:text-fg">Sidebar rows</Link>
      <span className="flex-1" />
      {children}
    </div>
  );
}

function ProjectView(): JSX.Element {
  const depth = useDepthNavigation();
  const thread = useMemo(projectThread, []);
  const [messages, setMessages] = useState(thread.messages);
  const [items, setItems] = useState(thread.items);
  const [queue, setQueue] = useState<PendingInput[]>(() => [queued(QUEUE_TEXTS[0]), queued(QUEUE_TEXTS[1]), queued('Reply when you reach a turn boundary.', 'front')]);
  const [jobs, setJobs] = useState<JobProgress[]>([]);
  const [streaming, setStreaming] = useState(false);
  const workers = useMemo(() => WORKERS.map(workerCard), []);
  const workersById = useMemo(() => new Map(workers.map((worker) => [worker.worker, worker])), [workers]);

  const deliver = () => {
    const next = queue[0];
    if (!next) return;
    const id = `h-${next.inputEvent.seq}`;
    const message = { id, messageId: id, type: 'user', content: next.text ?? '', timestamp: new Date().toISOString(), provider: 'claude', ...(next.attribution ? { attribution: next.attribution } : {}) } as ChatMessage;
    setQueue((all) => all.slice(1));
    setMessages((all) => [...all, message]);
    setItems((all) => [...all, { kind: 'message', message }]);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <LabBar>
        <button type="button" className={BAR_BUTTON} data-testid="lab-deliver" onClick={deliver} disabled={queue.length === 0}>Deliver next</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-queue" onClick={() => setQueue((all) => [...all, queued(QUEUE_TEXTS[all.length % QUEUE_TEXTS.length])])}>Queue one</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-queue-many" onClick={() => setQueue((all) => [...all, ...Array.from({ length: 8 }, (_, i) => queued(`${QUEUE_TEXTS[i % QUEUE_TEXTS.length]} (${i + 1})`))])}>Queue eight</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-job-start" onClick={() => setJobs((all) => [...all, job(all.length === 0 ? 'Checks before the trial restart' : `Conversations scored, batch ${all.length + 1}`, 412, 1204)])}>Start job</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-job-finish" onClick={() => setJobs((all) => { const i = all.findIndex((j) => !j.finishedAt && !j.stopped); return all.map((j, n) => (n === i ? { ...j, done: j.total, finishedAt: Date.now() } : j)); })}>Finish a job</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-job-stop" onClick={() => setJobs((all) => { const i = all.findIndex((j) => !j.finishedAt && !j.stopped); return all.map((j, n) => (n === i ? { ...j, stopped: 'Stopped by its agent' } : j)); })}>Stop a job</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-streaming" aria-pressed={streaming} onClick={() => setStreaming((on) => !on)}>{streaming ? 'Streaming' : 'Not streaming'}</button>
      </LabBar>
      <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background" data-peel-root data-morph-part="view">
        <ConversationHeader sessionId={PROJECT} title="Queue redesign" />
        <div className="relative flex flex-1 overflow-hidden" data-morph-part="page">
          <div className="relative flex min-w-0 flex-1 flex-col">
            <WorkersByIdContext.Provider value={workersById}>
              <MessageList
                sessionId={PROJECT}
                messages={messages}
                renderItems={items}
                isStreaming={streaming}
                onNavigateToSession={depth.drillIn}
                hydrationPhase="ready"
              />
            </WorkersByIdContext.Provider>
            <div className="z-10 flex w-full flex-shrink-0 flex-col items-center bg-bg pb-3 pt-3">
              <JobsStrip conversationId={PROJECT} jobs={jobs} />
              <QueuedMessages messages={queue} peel />
              <div className="w-full max-w-3xl px-4">
                <div className="rounded-lg border border-line px-3.5 py-2.5 text-sm text-fg-3">Reply</div>
              </div>
            </div>
          </div>
          <aside className="hidden w-[360px] flex-shrink-0 flex-col gap-px overflow-y-auto border-l border-line bg-bg px-2 py-3 md:flex" data-testid="lab-panel">
            <div className="px-2 pb-1.5 text-xs font-medium text-fg-2">Workers</div>
            {workers.map((worker) => (
              <WorkerRow key={worker.worker} worker={worker} coordinatorRunning={false} onOpen={depth.drillIn} pointed={false} pointing={false} />
            ))}
          </aside>
        </div>
      </div>
    </div>
  );
}

function WorkerView(): JSX.Element {
  const { workerId } = useParams<{ workerId: string }>();
  const worker = WORKERS.find((candidate) => candidate.id === workerId) ?? WORKERS[0];
  const messages = useMemo(() => workerThread(worker), [worker]);
  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <LabBar />
      <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background" data-peel-root data-morph-part="view">
        <ConversationHeader
          sessionId={worker.id}
          title={worker.task}
          parentConversationId={PROJECT}
          workerCube={{ working: worker.runtime === 'working', model: worker.model }}
        />
        <div className="relative flex flex-1 overflow-hidden" data-morph-part="page">
          <div className="relative flex min-w-0 flex-1 flex-col">
            <MessageList sessionId={worker.id} messages={messages} hydrationPhase="ready" />
            <div className="z-10 flex w-full flex-shrink-0 flex-col items-center bg-bg pb-3 pt-3">
              <div className="w-full max-w-3xl px-4">
                <div className="rounded-lg border border-line px-3.5 py-2.5 text-sm text-fg-3">Reply</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const INBOX: InboxItem[] = [
  { id: 'lab-i1', kind: 'decision', glyph: 'decision', priority: true, conversationId: 'lab-w-phone', projectTitle: 'Queue redesign', title: 'Queue redesign', reason: 'Asks you to decide', since: NOW - 12 * MIN, action: { kind: 'decision', decisionId: 'lab-d1', question: 'Should one long queued message be capped lower than a stack of short ones?', options: [{ label: 'One 30% cap for both', recommended: true }, { label: 'Cap a single message at 20%' }] } },
  { id: 'lab-i2', kind: 'decision', requestKind: 'go-ahead', glyph: 'decision', priority: true, conversationId: 'lab-w-reload', projectTitle: 'Sidebar archive fix', title: 'Sidebar archive fix', reason: 'Asks you to decide', since: NOW - 2 * 60 * MIN, context: ['The build passes on the restyle checkout and nothing else is deploying'], action: { kind: 'decision', decisionId: 'lab-d2', question: 'Allow pnpm deploy on the restyle checkout?', options: [{ label: 'Allow' }, { label: 'Hold' }] } },
  { id: 'lab-i3', kind: 'decision', requestKind: 'review', glyph: 'decision', priority: true, conversationId: 'lab-w-peel', projectTitle: 'Queue redesign', title: 'Queue redesign', reason: 'Asks you to decide', since: NOW - 3 * 60 * MIN, action: { kind: 'decision', decisionId: 'lab-d3', question: 'Reload test: both queued messages delivered once, in order. Ship the fix, or wait for the compaction case?', options: [{ label: 'Ship now' }, { label: 'Wait for compaction' }] } },
  { id: 'lab-i4', kind: 'decision', requestKind: 'info', glyph: 'decision', priority: true, conversationId: 'lab-w-reload', projectTitle: 'Nightly checks', title: 'Nightly checks', reason: 'Asks you to decide', since: NOW - 5 * 60 * MIN, action: { kind: 'decision', decisionId: 'lab-d4', question: 'Typecheck failed on main after the Inbox merge. Which branch should carry the fix?', options: [] } },
  { id: 'lab-i5', kind: 'decision', glyph: 'decision', priority: true, conversationId: 'lab-w-peel', projectTitle: 'Annotations', title: 'Annotations', reason: 'Asks you to decide', since: NOW - 7 * 60 * MIN, action: { kind: 'decision', decisionId: 'lab-d5', question: 'Keep the fixture sessions archived at creation, or archive them after the run?', options: [{ label: 'At creation', recommended: true }, { label: 'After the run' }] } },
] as InboxItem[];

function InboxLab(): JSX.Element {
  const [items, setItems] = useState(INBOX);
  const feed: InboxFeedResponse = useMemo(() => ({ items, decisions: [], priorityCount: items.length, totalCount: items.length, generatedAt: NOW }), [items]);
  const drop = (index: number) => setItems((all) => all.filter((_, i) => i !== index));
  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <LabBar>
        <button type="button" className={BAR_BUTTON} data-testid="lab-inbox-drop-first" onClick={() => drop(0)} disabled={items.length === 0}>Feed drops the first item</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-inbox-drop-third" onClick={() => drop(2)} disabled={items.length < 3}>Feed drops the third item</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-inbox-refresh" onClick={() => setItems((all) => all.map((item) => ({ ...item })))}>Feed refreshes, nothing changed</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-inbox-reset" onClick={() => setItems(INBOX)}>Reset</button>
      </LabBar>
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-testid="inbox-page" data-morph-part="view">
        <InboxView feed={feed} onChanged={() => {}} />
      </div>
    </div>
  );
}

const SIDEBAR_ROWS = [
  'Queue redesign', 'Sidebar archive fix', 'Onboarding v3 evaluation: rerun the simulated arms after the rubric change',
  'Nightly checks', 'Annotations', 'Release Board runs', 'Plan usage rings',
].map((title, i) => ({ id: `lab-s${i}`, title }));

function rowId(row: { id: string }): string {
  return row.id;
}

/** The sidebar's lists use the same named hook; this list is remounted on demand, as the sidebar is on a route change. */
function SidebarRowsList({ rows, onArchive }: { rows: typeof SIDEBAR_ROWS; onArchive: (id: string) => void }): JSX.Element {
  const shown = useLeavingRows('lab:sidebar-rows', rows, rowId);
  return (
    <div className="flex flex-col gap-px" data-testid="lab-rows">
      {shown.map((row) => (
        <LeavingRow key={row.id} leavingSince={row.leavingSince} gap={1}>
          <div className="group flex items-start gap-2.5 rounded-sm px-2 py-1.5 hover:bg-surface-2" data-lab-row={row.id}>
            <span className="mt-0.5 h-7 w-7 flex-shrink-0 rounded-[7px] bg-surface" />
            <span className="min-w-0 flex-1 break-words text-sm leading-snug text-fg-2">{row.item.title}</span>
            <button type="button" className="flex-shrink-0 text-xs text-fg-3 hover:text-fg cursor-pointer" onClick={() => onArchive(row.id)}>Archive</button>
          </div>
        </LeavingRow>
      ))}
    </div>
  );
}

function SidebarRowsLab(): JSX.Element {
  const [rows, setRows] = useState(SIDEBAR_ROWS);
  const [mount, setMount] = useState(0);
  const archive = (id: string) => setRows((all) => all.filter((row) => row.id !== id));
  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <LabBar>
        <button type="button" className={BAR_BUTTON} data-testid="lab-rows-archive-remount" onClick={() => { archive(rows[1]?.id ?? ''); setTimeout(() => setMount((n) => n + 1), 120); }} disabled={rows.length < 2}>Archive the second row, then remount the list</button>
        <button type="button" className={BAR_BUTTON} data-testid="lab-rows-reset" onClick={() => setRows(SIDEBAR_ROWS)}>Reset</button>
      </LabBar>
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[288px] flex-col gap-5 overflow-y-auto bg-bg-2 px-3 pb-3 pt-4">
          <div>
            <div className="pb-1.5 pl-[15px] pr-2 text-xs font-medium text-fg-3">Sessions</div>
            <SidebarRowsList key={mount} rows={rows} onArchive={archive} />
          </div>
          <div className="border-t border-line/70 pl-[15px] pt-3 text-xs font-medium text-fg-3" data-testid="lab-rows-below">Archived</div>
        </aside>
      </div>
    </div>
  );
}

export function SpatialMotionLab(): JSX.Element {
  return (
    <SessionPathContext.Provider value={labPath}>
      <Routes>
        <Route index element={<ProjectView />} />
        <Route path="w/:workerId" element={<WorkerView />} />
        <Route path="inbox" element={<InboxLab />} />
        <Route path="rows" element={<SidebarRowsLab />} />
      </Routes>
    </SessionPathContext.Provider>
  );
}
