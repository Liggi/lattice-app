/**
 * Right panel of a coordinator conversation, in the left sidebar's language:
 * small muted section labels, no rules between sections, rows lined up on
 * one icon column. The to-do list leads — Your calls, In progress with the
 * workers folded in, Next, then the last thing completed and Parked — and
 * Purpose, which rarely changes, comes last (2026-09-27). The list is derived
 * from what the coordinator has noted and its worker events together
 * (`StateOfPlaySection`). Each section renders nothing when it has nothing to
 * show, and the gap between sections goes with it.
 *
 * The server also folds a History of coordinator moves (`foldWorkerHistory`)
 * and `useWorkers` still returns it, but the panel does not render it: every
 * row restated a task or report already visible on a worker row or in the
 * thread.
 *
 * On a phone the panel is a sheet whose top bar carries the project's name
 * and Close; dragging that bar down closes it too (`PhoneSheet`).
 */

import React, { type JSX, useRef, useState } from 'react';
import { useSheet } from '@liggi/agent-ui-toolkit';
import type { ProfileRoster, SessionReference, WorkerCardState } from '@/types/worker-events';
import type { ProjectState } from '@/types/project-state';
import { ProjectDecisions } from '../Decision/Collection/DecisionCollection';
import { StateOfPlaySection } from './StateOfPlaySection';
import type { ShownDecision } from '@/types/decisions';
import type { HeldReply } from '@/types/held-replies';
import { useWatchWorkers } from '../../hooks/useWorkers';
import type { ProjectOutputs } from './project-outputs';

interface CoordinatorPanelProps {
  isOpen: boolean;
  onClose?: () => void;
  workers: WorkerCardState[];
  project: ProjectState | null;
  /** The coordinator's profile and its roles, when it is not on the built-in one. */
  profile?: ProfileRoster;
  coordinatorRunning: boolean;
  onOpenWorker?: (conversationId: string) => void;
  /** A job in Running opens its detail in Jobs (`job-links.ts`). */
  onOpenJob?: (jobId: string) => void;
  /** The coordinator's own id, so a wait naming it reads "the coordinator". */
  coordinatorId?: string;
  /** Names for the other sessions the wait lines mention by id. */
  sessionReferences?: Record<string, SessionReference>;
  /** The coordinator's latest question card once shown: a Your calls row. */
  decisions?: readonly ShownDecision[];
  /** Replies held in the panel before they go. */
  heldReplies?: ReadonlyMap<string, HeldReply>;
  /** When the user last replied about each thread and card. */
  repliedAt?: ReadonlyMap<string, number>;
  /** Screenshots and links the conversation has produced. */
  outputs?: ProjectOutputs | null;
  /** The project's name, at the top of the phone sheet. */
  title?: string | null;
}

const mobileSafeAreaInsetsStyle: React.CSSProperties = {
  paddingTop: 'var(--app-safe-area-top)',
  paddingRight: 'env(safe-area-inset-right, 0px)',
  paddingBottom: 'env(safe-area-inset-bottom, 0px)',
  paddingLeft: 'env(safe-area-inset-left, 0px)',
};

/**
 * The panel as a phone sheet over the dimmed chat. Its handle and title bar
 * drag it: down past 40% of its height, or with a flick, closes it, and the
 * chat's dimming follows the sheet. Only that bar listens, so scrolling the
 * sheet's body never moves the sheet. Tapping the chat above closes it too.
 */
function PhoneSheet({ title, onClose, children }: { title?: string | null; onClose?: () => void; children: React.ReactNode }): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const handle = useRef<HTMLDivElement | null>(null);
  const { close } = useSheet({ root, sheet, handle, onClose: () => onClose?.() });
  return (
    <div ref={root} className="tac-sheet-root md:hidden fixed inset-0 z-50 flex flex-col justify-end" style={mobileSafeAreaInsetsStyle}>
      <div className="tac-sheet-backdrop absolute inset-0 bg-black/55" onClick={close} aria-hidden />
      <div
        ref={sheet}
        data-testid="coordinator-sheet"
        className="tac-sheet tac-sheet-fill relative flex max-h-[88%] min-h-0 flex-col rounded-t-2xl border-t border-line bg-surface [--panel-bg:var(--color-surface)]"
      >
        <div ref={handle} data-testid="coordinator-sheet-grip" className="tac-sheet-handle shrink-0">
          <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-line-2" aria-hidden />
          <div className="flex items-center gap-4 pl-5 pr-3 pt-1.5">
            <span className="min-w-0 flex-1 break-words text-[16px] font-medium leading-snug text-fg">{title}</span>
            {onClose && (
              <button
                onClick={close}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end px-2 text-[14px] text-fg-2 hover:text-fg transition-colors touch-manipulation"
                aria-label="Close panel"
              >
                Close
              </button>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}

export function CoordinatorPanel({ isOpen, onClose, workers, project, profile, coordinatorRunning, onOpenWorker, onOpenJob, coordinatorId, sessionReferences, decisions, heldReplies, repliedAt, outputs, title }: CoordinatorPanelProps): JSX.Element | null {
  // The worker whose name is under the pointer in a wait line, lit in the list.
  const [pointedWorker, setPointedWorker] = useState<string | null>(null);
  useWatchWorkers(coordinatorId ?? null, isOpen && workers.some((worker) => worker.phase === 'working'));
  if (!isOpen) return null;
  const waitContext = { workers, coordinatorId, references: sessionReferences, onPointWorker: setPointedWorker, onOpenSession: onOpenWorker };

  const content = (
    <div className={`flex flex-col gap-7 px-3 py-5 ${pointedWorker ? 'ref-spotlight' : ''}`}>
      {coordinatorId && <ProjectDecisions project={coordinatorId} />}
      <StateOfPlaySection
        project={project}
        profile={profile}
        workers={workers}
        coordinatorId={coordinatorId}
        coordinatorRunning={coordinatorRunning}
        onOpenWorker={onOpenWorker}
        onOpenJob={onOpenJob}
        waitContext={waitContext}
        pointedWorker={pointedWorker}
        decisions={decisions}
        heldReplies={heldReplies}
        repliedAt={repliedAt}
        outputs={outputs}
      />
    </div>
  );

  return (
    <>
      <PhoneSheet title={title} onClose={onClose}>{content}</PhoneSheet>

      {/* Desktop: side panel */}
      <aside data-testid="coordinator-panel" className="hidden md:flex md:flex-col w-[360px] border-l border-line bg-bg flex-shrink-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto scrollbar-auto-hide">{content}</div>
      </aside>
    </>
  );
}
