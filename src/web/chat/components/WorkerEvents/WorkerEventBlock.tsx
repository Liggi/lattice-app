/**
 * Thread blocks for a coordinator's worker events (see
 * `src/types/worker-events.ts`). Three shapes:
 *
 * - started:  a bordered block naming the worker and its task.
 * - answered: one quiet, borderless line with the substance of what the
 *             coordinator told the worker; the exchange opens on click.
 * - reported: a bordered block led by a result title and two to four short
 *             lines, one fact each (the server's summary, see
 *             `services/sessions/worker-report-summary.ts`), with the report
 *             itself underneath on Full report and a way into the worker's
 *             session. A report with no summary — everything before
 *             2026-09-21, and anything written while the generation gate is
 *             closed — shows the report itself, clipped and expandable, which
 *             is what every report did before.
 *             The server stores the reply the worker ended its turn on;
 *             events from before 2026-09-20 hold the whole turn, progress
 *             lines first, and show that as stored.
 *
 * A worker's question is never a thread item — the Workers panel shows it
 * while it is open (2026-09-19 flow agreement).
 */

import React, { type JSX, useContext, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRightLeft, ChevronDown, ChevronRight, MessageSquare, SquarePen } from 'lucide-react';
import { SessionStateIcon } from '../shared/session-state-icon/SessionStateIcon';
import { WorkersByIdContext, workerGlyph } from '../shared/session-state-icon/worker-glyph';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { mathRehypePlugins, remarkMathSafe } from '../../utils/markdown-math';
import { remarkSlackBullets } from '../../utils/slack-bullets';
import { markdownComponents } from '../MessageList/MessageItem';
import { AddReactionButton, ReactionChips, firstLine, type ReactionTarget } from '../MessageReactions/MessageReactions';
import type { ChatMessage } from '../../types';
import { Reveal, REVEAL_MS, holdDisclosureAnchor } from '@liggi/agent-ui-toolkit';
import { markMorphOrigin } from '../../utils/depth-morph';
import { prefersReducedMotion } from '../../utils/view-transition';
import { reportSummaryPoints, stripWorkerQuestionMarker, type WorkerAnsweredData, type WorkerMovedData, type WorkerReassignedData, type WorkerReportedData, type WorkerReportSummaryData, type WorkerStartedData } from '@/types/worker-events';

interface WorkerEventBlockProps {
  message: ChatMessage;
  onNavigateToSession?: (sessionId: string) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function providerLabel(provider: string): string {
  if (provider === 'claude') return 'Claude';
  if (provider === 'codex') return 'Codex';
  return provider;
}

const PROSE = 'prose max-w-none text-sm leading-[1.55] dark:prose-invert';

export function WorkerEventBlock({ message, onNavigateToSession }: WorkerEventBlockProps): JSX.Element | null {
  const event = message.workerEvent;
  if (!event) return null;
  const time = formatTime(message.timestamp);

  switch (event.type) {
    case 'worker:started':
      return <StartedBlock data={event.data as WorkerStartedData} time={time} onNavigateToSession={onNavigateToSession} />;
    case 'worker:reassigned':
      return <ReassignedLine data={event.data as WorkerReassignedData} time={time} />;
    case 'worker:moved':
      return <MovedLine data={event.data as WorkerMovedData} time={time} />;
    case 'worker:answered':
      return <AnsweredLine data={event.data as WorkerAnsweredData} time={time} />;
    case 'worker:reported':
      // A repeated wait the coordinator was not sent; the card shows it.
      if ((event.data as WorkerReportedData).quietRepeat) return null;
      return (
        <ReportedBlock
          messageId={message.messageId}
          data={event.data as WorkerReportedData}
          summary={event.reportSummary ?? null}
          time={time}
          onNavigateToSession={onNavigateToSession}
        />
      );
    default:
      return null;
  }
}

function StartedBlock({
  data,
  time,
  onNavigateToSession,
}: {
  data: WorkerStartedData;
  time: string;
  onNavigateToSession?: (sessionId: string) => void;
}) {
  const known = useContext(WorkersByIdContext).get(data.worker);
  const glyph = workerGlyph(known ?? { provider: data.provider, model: data.model });
  const when = data.movedFrom ? `Moved here from ${data.movedFrom.project ?? data.movedFrom.coordinator} ${time}` : `Started ${time}`;
  const who = [`${providerLabel(data.provider)} worker`, data.model].filter(Boolean).join(', ');
  const row = (
    <>
      <span data-morph-part="cube" className="flex h-[19px] shrink-0 items-center text-fg-3">
        <SessionStateIcon state={{ kind: 'idle' }} variant="session" glyph={glyph} size={16} />
      </span>
      <span className="min-w-0 flex-1 break-words leading-[1.45]">
        {/* A box of its own, so the task can travel into the top bar when the worker is opened. */}
        <span data-morph-part="title" className="inline-block max-w-full align-top text-fg-2">{data.task}</span>
        {data.movedFrom && <span className="ml-2 text-fg-3">moved here from {data.movedFrom.project ?? data.movedFrom.coordinator}</span>}
      </span>
      {time && <span className="shrink-0 text-xs tabular-nums leading-[19px] text-fg-3">{time}</span>}
    </>
  );
  // One quiet row: the cube, the task, the time. Which model runs it is on hover.
  return onNavigateToSession ? (
    <button
      type="button"
      data-testid="worker-started"
      data-morph-worker={data.worker}
      data-morph-surface="thread"
      onClick={(event) => { markMorphOrigin(event.currentTarget); onNavigateToSession(data.worker); }}
      title={`${who}. ${when}. Open the worker's session`}
      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] hover:bg-surface-2"
    >
      {row}
    </button>
  ) : (
    <div data-testid="worker-started" data-morph-worker={data.worker} data-morph-surface="thread" title={`${who}. ${when}`} className="flex w-full items-start gap-2.5 px-2.5 py-1.5 text-[13.5px]">
      {row}
    </div>
  );
}

/**
 * The coordinator moved a worker on to something else. One line and nothing
 * to expand: the whole event is the new task, and the brief that came with it
 * is the `worker:answered` directly below. The old name is shown struck
 * through beside it so the thread reads as the change rather than as a second
 * dispatch — the dispatch block above still stands where it happened.
 */
function ReassignedLine({ data, time }: { data: WorkerReassignedData; time: string }) {
  return (
    <div
      data-testid="worker-reassigned"
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-fg-2"
    >
      <SquarePen size={14} className="shrink-0 text-fg-3" />
      <span className="min-w-0 flex-1 leading-[1.4]">
        <span className="text-fg-2">Moved the worker on to</span>
        <span className="ml-2 text-fg">{data.task}</span>
        {data.previousTask && <span className="text-fg-3"> (was {data.previousTask})</span>}
      </span>
      {time && <span className="shrink-0 text-xs text-fg-3">{time}</span>}
    </div>
  );
}

/**
 * The worker left for another project (`session move-worker`). Its card goes
 * from this panel; this line is where the thread says where it went.
 */
function MovedLine({ data, time }: { data: WorkerMovedData; time: string }) {
  return (
    <div
      data-testid="worker-moved"
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-fg-2"
    >
      <ArrowRightLeft size={14} className="shrink-0 text-fg-3" />
      <span className="min-w-0 flex-1 leading-[1.4]">
        <span className="text-fg-2">Moved the worker to {data.project ?? data.to}</span>
        <span className="ml-2 text-fg">{data.task}</span>
      </span>
      {time && <span className="shrink-0 text-xs text-fg-3">{time}</span>}
    </div>
  );
}

function AnsweredLine({ data, time }: { data: WorkerAnsweredData; time: string }) {
  const [open, setOpen] = useState(false);
  const verb = data.passedOn ? 'Passed on to the worker'
    : data.question ? 'Coordinator answered the worker'
    : 'Coordinator told the worker';
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div data-testid="worker-answered" className={`rounded-lg ${open ? 'bg-surface' : ''}`}>
      <button
        type="button"
        onClick={(event) => { holdDisclosureAnchor(event.currentTarget); setOpen((value) => !value); }}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-fg-2 hover:bg-surface-2"
      >
        <MessageSquare size={14} className="shrink-0 text-fg-3" />
        <span className="min-w-0 flex-1 leading-[1.4]">
          <span className="text-fg-3">{verb}</span>
          {data.summary && <span className="ml-2 text-fg-2">{data.summary}</span>}
        </span>
        {time && <span className="shrink-0 text-xs text-fg-3">{time}</span>}
        <Chevron size={13} className="shrink-0 text-fg-3" />
      </button>
      <Reveal open={open}>
        <div className="flex flex-col gap-3 px-3 pb-3 pt-1 pl-[33px] text-[13px] leading-[1.45] text-fg">
          {data.question && (
            <div className="flex flex-col gap-0.5">
              <div className="text-[11.5px] font-medium text-fg-3">Worker asked</div>
              <div className={PROSE}>
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkMathSafe, remarkSlackBullets]} rehypePlugins={mathRehypePlugins} components={markdownComponents}>{stripWorkerQuestionMarker(data.question)}</ReactMarkdown>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            <div className="text-[11.5px] font-medium text-fg-3">{data.passedOn ? 'Coordinator, passing on your answer' : 'Coordinator'}</div>
            <div className={PROSE}>
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkMathSafe, remarkSlackBullets]} rehypePlugins={mathRehypePlugins} components={markdownComponents}>{data.text}</ReactMarkdown>
            </div>
          </div>
        </div>
      </Reveal>
    </div>
  );
}

const REPORT_CLIP_PX = 176;

/**
 * A clipped report growing to its whole height, or shrinking back to the clip,
 * rather than jumping. `from` is the body's height before the toggle.
 */
function easeReportHeight(body: HTMLElement, from: number): void {
  if (prefersReducedMotion() || typeof body.animate !== 'function') return;
  const to = body.getBoundingClientRect().height;
  if (Math.abs(to - from) < 1) return;
  body.animate(
    [{ maxHeight: `${from}px`, overflow: 'hidden' }, { maxHeight: `${to}px`, overflow: 'hidden' }],
    { duration: REVEAL_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
  );
}

/**
 * The summary: a result line, then the facts under it one per line. A single
 * fact is written as a plain line rather than a list of one, which is what a
 * summary written before 2026-09-21 (a paragraph) also renders as.
 */
function SummaryLines({ title, text }: { title: string; text: string }) {
  const points = reportSummaryPoints(text);
  return (
    <div className="mt-1.5" data-testid="worker-report-summary">
      <div className="text-sm font-medium leading-[1.4] text-fg">{title}</div>
      {points.length === 1 ? (
        <div className="mt-1 text-[13px] leading-[1.5] text-fg-2">{points[0]}</div>
      ) : (
        <ul className="mt-1.5 flex flex-col gap-1">
          {points.map((point, index) => (
            <li key={index} className="flex gap-2 text-[13px] leading-[1.5] text-fg-2">
              <span aria-hidden className="mt-[7px] h-[3px] w-[3px] shrink-0 rounded-full bg-fg-3" />
              <span className="min-w-0">{point}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A report card. What it leads with depends on whether the server has written
 * a summary for this report yet:
 *
 * - With one: the result title, then one fact per line, and the report itself
 *   only on Full report. The point of the card is that the user can follow the
 *   thread without opening anything, and a line per fact is what makes it
 *   scannable rather than a second paragraph to read.
 * - Without one: the report, clipped and expandable, as before. Reports
 *   predating the summary writer and reports written while its gate is closed
 *   both land here, and neither is a broken card — nothing on it says a
 *   summary is missing.
 *
 * "Reported" stays on the card in both shapes. The summary is a shorter
 * retelling of the worker's own claim, not a finding anyone has checked, and
 * the label plus the report underneath it are what keep that visible.
 */
function ReportedBlock({
  messageId,
  data,
  summary,
  time,
  onNavigateToSession,
}: {
  messageId: string;
  data: WorkerReportedData;
  summary: WorkerReportSummaryData | null;
  time: string;
  onNavigateToSession?: (sessionId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const bodyNode = useRef<HTMLDivElement | null>(null);
  const bodyRef = React.useCallback((node: HTMLDivElement | null) => {
    bodyNode.current = node;
    if (node) setClipped(node.scrollHeight > REPORT_CLIP_PX + 8);
  }, []);
  // A report with no summary is clipped, not hidden: its height before the toggle is where it grows or shrinks from.
  const heightBefore = useRef<number | null>(null);
  useLayoutEffect(() => {
    const from = heightBefore.current;
    heightBefore.current = null;
    if (from !== null && bodyNode.current) easeReportHeight(bodyNode.current, from);
  }, [expanded]);
  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    holdDisclosureAnchor(event.currentTarget);
    heightBefore.current = bodyNode.current?.getBoundingClientRect().height ?? null;
    setExpanded((value) => !value);
  };
  // With a summary the report is hidden rather than clipped, so there is
  // always something behind Full report and no measurement to make.
  const canToggle = summary !== null || clipped || expanded;
  const reaction: ReactionTarget = { messageId, excerpt: summary?.title ?? firstLine(data.text), worker: data.worker };
  return (
    <div data-testid="worker-reported" className="px-2.5 py-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
        <span className="text-fg-3">Reported</span>
        {data.movedFrom && (
          <span className="text-[11px] text-fg-3">carried over from {data.movedFrom.project ?? data.movedFrom.coordinator}</span>
        )}
        <span className="flex-1" />
        {data.model && <span className="text-[11px] text-fg-3">{data.model}</span>}
        {time && <span className="text-[11px] text-fg-3">{time}</span>}
      </div>
      {summary && <SummaryLines title={summary.title} text={summary.text} />}
      {summary ? (
        <Reveal open={expanded}>
          <div className="mt-3">
            <div className={PROSE} data-testid="worker-report-body">
              <ReactMarkdown remarkPlugins={[remarkGfm, remarkMathSafe, remarkSlackBullets]} rehypePlugins={mathRehypePlugins} components={markdownComponents}>{data.text}</ReactMarkdown>
            </div>
          </div>
        </Reveal>
      ) : (
        <div className="relative mt-1.5">
          <div
            ref={bodyRef}
            className={PROSE}
            style={expanded ? undefined : { maxHeight: REPORT_CLIP_PX, overflow: 'hidden' }}
            data-testid="worker-report-body"
          >
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMathSafe, remarkSlackBullets]} rehypePlugins={mathRehypePlugins} components={markdownComponents}>{data.text}</ReactMarkdown>
          </div>
          {!expanded && clipped && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-bg to-transparent" />
          )}
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {canToggle && (
          <button
            type="button"
            onClick={toggle}
            aria-expanded={expanded}
            className="text-fg-3 hover:text-fg"
          >
            {expanded ? 'Show less' : 'Full report'}
          </button>
        )}
        {onNavigateToSession && (
          <button
            type="button"
            onClick={() => onNavigateToSession(data.worker)}
            className="text-fg-3 hover:text-fg"
          >
            Open agent session
          </button>
        )}
        <span className="flex-1" />
        <ReactionChips target={reaction} className="-my-1" />
        <AddReactionButton target={reaction} className="-my-1" />
      </div>
    </div>
  );
}
