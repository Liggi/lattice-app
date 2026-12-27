import { type JSX, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { DecisionCard } from '@liggi/agent-ui-toolkit';
import { isOpenDecision, isUnresolvedDecision, type DecisionAskedData, type DecisionState, type ThreadDecisions } from '@/types/decisions';
import { usePlugins } from '../../plugins/PluginsContext';
import { ErrorBoundary } from '../ErrorBoundary';
import { ArtifactBlock, ContextBlock, MetricsBlock } from '../Inbox/InboxActions';
import { PaperQuestion } from './PaperQuestion';

/** Told whether an open card is in sight in the chat, so its question can be kept in reach when it is not. */
type OnCardInSight = (decisionId: string, inSight: boolean) => void;

const DecisionsContext = createContext<{ sessionId?: string; decisions: ThreadDecisions; onCardInSight?: OnCardInSight } | null>(null);

export function DecisionsProvider({ sessionId, decisions, onCardInSight, children }: {
  sessionId?: string;
  decisions: ThreadDecisions;
  onCardInSight?: OnCardInSight;
  children: ReactNode;
}): JSX.Element {
  return <DecisionsContext.Provider value={{ sessionId, decisions, onCardInSight }}>{children}</DecisionsContext.Provider>;
}

/** Fractions of the card at which sight is re-checked: fine enough to catch a third of a tall card. */
const SIGHT_THRESHOLDS = Array.from({ length: 21 }, (_, i) => i / 20);

/**
 * Whether an open card is in sight in the chat's scroller: at least a third
 * of it, or of the first 240px of a card taller than that. The scroller ends
 * at the composer dock, so a card behind the dock is out of sight. A card
 * that unmounts (scrolled past the rendered history) is out of sight too.
 */
function useCardSight(decisionId: string, open: boolean, onCardInSight: OnCardInSight | undefined) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!open || !onCardInSight || !node) return;
    const root = node.closest('[data-testid="message-list"]');
    const observer = new IntersectionObserver(([entry]) => {
      const needed = Math.min(entry.boundingClientRect.height, 240) / 3;
      onCardInSight(decisionId, entry.isIntersecting && entry.intersectionRect.height >= needed);
    }, { root, threshold: SIGHT_THRESHOLDS });
    observer.observe(node);
    return () => {
      observer.disconnect();
      onCardInSight(decisionId, false);
    };
  }, [decisionId, open, onCardInSight]);
  return ref;
}

const NONE: ReadonlySet<string> = new Set();

/** Inbox ids of answers the user took back before the agent read them; their messages are not shown. */
export function useWithdrawnAnswers(): ReadonlySet<string> {
  return useContext(DecisionsContext)?.decisions.withdrawnAnswers ?? NONE;
}

/** The newest of these questions that still takes an answer, preferring one that waits on it. */
export function useOpenAsk(ids: readonly string[]): string | null {
  const byId = useContext(DecisionsContext)?.decisions.byId;
  const open = ids.filter((id) => { const state = byId?.get(id); return state && isOpenDecision(state); });
  return open.filter((id) => !byId?.get(id)?.asked.optional).at(-1) ?? open.at(-1) ?? null;
}

/** Answers a question as a tap on its card does. Throws with why, when it couldn't be. */
export async function answerQuestion(sessionId: string, decisionId: string, answer: string, edit?: string): Promise<void> {
  const response = await fetch(`/api/harness/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(decisionId)}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(edit === undefined ? { answer } : { answer, edit }),
  });
  if (response.ok) return;
  const body = await response.json().catch(() => null) as { error?: string } | null;
  throw new Error(body?.error ?? `HTTP ${response.status}`);
}

/** Takes back an answer or dismissal from the panel before it goes (`held-replies.ts`). */
async function undoHeld(sessionId: string, replyId: string): Promise<void> {
  const response = await fetch(`/api/conv/${encodeURIComponent(sessionId)}/project/replies/${encodeURIComponent(replyId)}/undo`, { method: 'POST' });
  if (response.ok) return;
  const body = await response.json().catch(() => null) as { error?: string } | null;
  console.error('Undoing the answer failed:', body?.error ?? `HTTP ${response.status}`);
}

/** The user declines to answer: the card closes as dismissed and the agent is told. */
export const dismissQuestion = (sessionId: string, decisionId: string): Promise<void> => postTo(sessionId, decisionId, 'dismiss');

async function postTo(sessionId: string, decisionId: string, action: 'dismiss' | 'later' | 'restore'): Promise<void> {
  const response = await fetch(`/api/harness/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(decisionId)}/${action}`, { method: 'POST' });
  if (response.ok) return;
  const body = await response.json().catch(() => null) as { error?: string } | null;
  throw new Error(body?.error ?? `HTTP ${response.status}`);
}

/** Brings back a question the user dismissed, set aside or asked to have changed. */
export const restoreQuestion = (sessionId: string, decisionId: string): Promise<void> => postTo(sessionId, decisionId, 'restore');

/** Keeps a question for later: it can still be answered, and nothing counts it as waiting. */
export const setAsideQuestion = (sessionId: string, decisionId: string): Promise<void> => postTo(sessionId, decisionId, 'later');

/** Why a card no longer takes an answer, in the line that replaces its options. */
function closedLabel(state: DecisionState | undefined): string | undefined {
  if (state?.replaced) return state.asked.topic ? 'Replaced by a newer version' : 'Replaced by a later question';
  if (state?.dismissed) return 'Dismissed';
  if (state?.withdrawn) return state.withdrawn.reason ? `Withdrawn: ${state.withdrawn.reason}` : 'Withdrawn';
  if (state?.answer != null || state?.settled) return undefined;
  if (state?.changes) return `You asked for changes: ${state.changes.text}`;
  if (state?.withheld) return `Being checked again: ${state.withheld.reason}`;
  if (state?.later) return 'Set aside for later';
  return undefined;
}

/**
 * An agent's question to the user (`lattice ask`). Once answered the card
 * keeps only the question: the answer is the user's own message below it,
 * whether they tapped an option or wrote to the thread instead. Only a tapped
 * answer can be changed from the card. An open card can be dismissed
 * without answering, as it can from the strip above the composer and the
 * panel's Needs you row.
 *
 * A question asked with pictures shows them above its options, with the
 * context the Inbox gives. In a scene (`paper`) it is written on the letter
 * itself, always with its context and what it was asked with, which Chat has
 * in the messages around it. A plugin's card is the plugin's to draw, and is
 * the same everywhere.
 */
export function DecisionAskCard({ decision, paper }: { decision: DecisionAskedData; paper?: { /** To the reply before it, when there is one. */ onEarlier?: () => void } }): JSX.Element {
  const context = useContext(DecisionsContext);
  const state = context?.decisions.byId.get(decision.id);
  const questions = [{
    question: decision.question,
    detail: decision.detail,
    options: decision.options.map((option) => ({ label: option.label, description: option.consequence, recommended: option.recommended })),
  }];
  const sessionId = context?.sessionId;
  const open = Boolean(state && isOpenDecision(state));

  // A plugin's own view of the card, with the text the user edited in it and anything stopping its action.
  const View = usePlugins().cardViews.get(decision.action && decision.view ? `${decision.action.plugin}:${decision.view}` : '');
  const edit = useRef<string | undefined>(undefined);
  const [blockedWhy, setBlockedWhy] = useState<string | null>(null);
  const setEdit = useCallback((value: string | undefined) => { edit.current = value; }, []);
  const blockRuns = useCallback((reason: string | null) => setBlockedWhy(reason), []);
  const runs = decision.action?.runs;

  const onAnswer = sessionId
    ? (answers: Record<string, string>) => {
      const answer = answers[decision.question] ?? '';
      return answerQuestion(sessionId, decision.id, answer, View && answer === runs ? edit.current : undefined);
    }
    : undefined;

  const sightRef = useCardSight(decision.id, open, context?.onCardInSight);
  const onDismiss = sessionId && open
    ? () => dismissQuestion(sessionId, decision.id).catch((err: unknown) => console.error('Dismissing the question failed:', err))
    : undefined;

  // A normal chat message settles an open question. Keep it in sight for
  // the composer dock, but leave free-text entry to the composer.
  if (open && !decision.action && decision.options.length === 0) {
    return (
      <div ref={sightRef} className="flex items-start gap-2">
        <div className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed">
          <p>{decision.question}</p>
          {decision.detail && <p className="mt-2">{decision.detail}</p>}
          <p className="mt-1 text-sm text-muted-foreground">Type your answer in the reply box</p>
        </div>
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss the question" title="Dismiss" className="p-1 rounded text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10">
            <X size={14} />
          </button>
        )}
      </div>
    );
  }

  const restorable = state && isUnresolvedDecision(state) && !state.held && (state.dismissed || state.changes || state.later);
  const pictures = decision.artifact?.images?.length ? decision.artifact : undefined;

  const card = {
    draftKey: decision.id,
    questions,
    answered: state?.answer != null || state?.settled ? {} : undefined,
    closed: closedLabel(state),
    onRestore: sessionId && restorable ? () => restoreQuestion(sessionId, decision.id).catch((err: unknown) => console.error('Bringing the question back failed:', err)) : undefined,
    canChange: state?.latest && state.answer != null && !state.actionRan,
    onAnswer,
    onDismiss,
    held: state?.held && sessionId ? { answer: state.held.answer, label: state.held.kind === 'changes' ? 'Changes requested' : undefined, onUndo: () => undoHeld(sessionId, state.held!.id) } : undefined,
  };
  if (paper && !decision.action) return <div ref={sightRef}><PaperQuestion decision={decision} card={card} onEarlier={paper.onEarlier} /></div>;

  return (
    <div ref={sightRef}>
      <DecisionCard
        {...card}
        material={(pictures || decision.change) && (
          <div className="flex flex-col gap-3">
            {decision.change && <p className="text-[13px] leading-[1.45] text-fg-2"><strong className="font-medium text-accent">Updated</strong> {decision.change}</p>}
            {pictures && paper && <ArtifactBlock artifact={pictures} inRow />}
            {pictures && <ContextBlock bullets={decision.context} />}
            {pictures && <MetricsBlock metrics={decision.metrics} />}
            {pictures && !paper && <ArtifactBlock artifact={pictures} inRow />}
          </div>
        )}
        blocked={View && open && runs && blockedWhy ? { [runs]: blockedWhy } : undefined}
        body={View && decision.action ? (
          <ErrorBoundary name={`plugin card ${decision.action.plugin}:${decision.view}`}>
            <div data-lattice-plugin={decision.action.plugin}>
              <View
                cardId={decision.id}
                conversationId={sessionId ?? ''}
                payload={decision.action.payload}
                open={open}
                answer={state?.answer ?? null}
                actionRan={state?.actionRan ?? false}
                setEdit={setEdit}
                blockRuns={blockRuns}
              />
            </div>
          </ErrorBoundary>
        ) : undefined}
      />
    </div>
  );
}
