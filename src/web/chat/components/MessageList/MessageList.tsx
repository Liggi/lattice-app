/* oxlint-disable react-doctor/no-giant-component, react-doctor/prefer-useReducer, react-doctor/no-render-in-render */
import React, { type JSX, useRef, useMemo, useCallback, useEffect, useState } from 'react';
import { ArrowDown, ChevronRight, GitBranch, Loader2 } from 'lucide-react';
import { MessageItem } from './MessageItem';
import { ErrorBoundary } from '../ErrorBoundary';
import { AskUserQuestionTool } from '@liggi/agent-ui-toolkit';
import { CompactionDivider } from './CompactionDivider';
import { SkillConversationContext } from './SkillHeading';
import { WorkerEventBlock } from '../WorkerEvents/WorkerEventBlock';
import { DismissalLine } from '../WorkerEvents/DismissalLine';
import { FeedbackProposalCard } from '../Feedback/FeedbackProposalCard';
import { DecisionAskCard, useWithdrawnAnswers } from '../Decision/DecisionAskCard';
import { ExplainCard } from '../Explain/ExplainCard';
import { BLOCK_BUDGET_BASE, BLOCK_BUDGET_STEP } from './message-list-constants';
import { useMessageAnimation } from './use-message-animation';
import type { LeftAt } from '../../navigation/visits';
import { useScrollManagement } from './use-scroll-management';
import { useBlockBudget } from './use-block-budget';
import { useJumpToMessage } from './use-jump-to-message';
import { useSelectionClipboard } from '../../utils/selection-clipboard';
import type { ChatMessage, ToolResult, QuestionRequest, PendingQuestion } from '../../types';
import type { RenderItem } from '../../hooks/useHarnessSession';
import type { ActionTraceEntry, HydrationPhase } from '@liggi/agent-ui-harness/client';
import { CollapsedToolGroup, Reveal, holdDisclosureAnchor, type BackgroundTaskState } from '@liggi/agent-ui-toolkit';
import { useRenderOrderDetector } from '../../hooks/useRenderOrderDetector';
import { isBlankText } from '../../utils/blank-text';
import { CLAUDE_QUESTION_ID_PREFIX } from '@/types/decisions';

interface BranchLineage {
  parentSessionId: string;
  atTurn: number;
  branchPointMessageId?: string; // Server-computed message ID for the branch point
}

type MessageProvider = NonNullable<ChatMessage['provider']>;

export interface MessageListProps {
  sessionId?: string;
  messages: ChatMessage[];
  /** Grouped render items from the harness. When provided, groups render as
   *  CollapsedToolGroup instead of individual MessageItems. */
  renderItems?: RenderItem[];
  toolResults?: Record<string, ToolResult>;
  childrenMessages?: Record<string, ChatMessage[]>;
  expandedTasks?: Set<string>;
  onToggleTaskExpanded?: (toolUseId: string) => void;
  isLoading?: boolean;
  isStreaming?: boolean;
  streamingProvider?: MessageProvider;
  currentQuestionRequest?: QuestionRequest | null;
  onAnswerQuestion?: (questionId: string, answers: Record<string, string>) => void;
  /** Pending question from DB (for session recovery) */
  pendingQuestion?: PendingQuestion | null;
  onAnswerPendingQuestion?: (questionId: string, answers: Record<string, string>) => void;
  onDismissPendingQuestion?: (questionId: string) => void;
  // Pagination props
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  // Branch lineage (for child sessions - shows where they branched from)
  branchLineage?: BranchLineage;
  onNavigateToSession?: (sessionId: string) => void;
  // True while a provider switch API call is in flight
  isSwitchingProvider?: boolean;
  // Which provider we're switching to (for indicator text)
  switchingToProvider?: MessageProvider;
  // Message ID to scroll to (used by history turn jump)
  jumpToMessageId?: string | null;
  /** The place the reader left, while the jump is bringing them back to it. The list is not shown until they are there. */
  returnTo?: LeftAt | null;
  // Called once the jump target has been handled
  onJumpHandled?: () => void;
  // Called when the jump target is not among the conversation's messages
  onJumpMissing?: () => void;
  // Called when the reader scrolls back to the live end
  onFollowLive?: () => void;
  /** Seq of the oldest event loaded; changes when history is added or dropped above the reader. */
  historyStart?: number | null;
  /** See `useScrollManagement`. */
  newest?: number;
  covered?: boolean;
  settled?: boolean;
  sends?: number;
  /** Told when the reader gets to the live end or leaves it. */
  onFollowing?: (following: boolean) => void;
  inlinePermissionPrompt?: React.ReactNode;
  /** Under the last message, once the agent has finished. */
  replies?: React.ReactNode;
  onPlanApprove?: () => void | Promise<void>;
  onPlanReject?: () => void | Promise<void>;
  /** Per-plan historical outcomes derived from the event stream. */
  planOutcomes?: Record<string, 'approved' | 'rejected'>;
  /** Background command states keyed by tool_use_id, for the Bash cards. */
  backgroundTaskStates?: Record<string, BackgroundTaskState>;
  /** Recent reducer actions — threaded to render order detector for causal tracing. */
  actionTrace?: ActionTraceEntry[];
  /** Harness hydration phase. Controls entry animations and whether the
   *  scroll-up load-more observer is armed. Required so this component
   *  can't forget to honor hydration semantics. */
  hydrationPhase: HydrationPhase;
}

interface MessageGroup {
  type: 'user' | 'assistant' | 'error' | 'system';
  messages: ChatMessage[];
  groupIndex: number;
}

const EMPTY_TOOL_RESULTS: Record<string, ToolResult> = {};
const EMPTY_CHILDREN_MESSAGES: Record<string, ChatMessage[]> = {};

function isCompactionBoundaryMessage(message: ChatMessage): boolean {
  return message.type === 'system' && message.systemSubtype === 'compact_boundary';
}

function isWorkerEventMessage(message: ChatMessage): boolean {
  return message.type === 'system' && message.systemSubtype === 'worker';
}

/**
 * A coordinator's own tool use between two pieces of conversation: one quiet
 * line saying what it did (or is doing), opening to the ordinary rows.
 */
function FoldedMachineryRow({ item, renderBody }: {
  item: Extract<RenderItem, { kind: 'folded' }>;
  renderBody: (ri: RenderItem, isStreamingMessage: boolean) => React.ReactNode;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const active = item.temporalState === 'active';
  return (
    <div data-testid="folded-machinery">
      <button
        type="button"
        onClick={(event) => { holdDisclosureAnchor(event.currentTarget); setOpen((v) => !v); }}
        aria-expanded={open}
        className="flex items-center gap-1.5 py-1 text-xs text-fg-3 hover:text-fg-2 transition-colors cursor-pointer max-w-full min-w-0"
      >
        {active
          ? <Loader2 size={12} className="animate-spin flex-shrink-0" />
          : <ChevronRight size={12} className={`flex-shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />}
        {active ? (
          // While it runs the row stays one line: a long command's hint is cut
          // with an ellipsis here, and opening the row shows the whole call.
          <span className="flex min-w-0 text-left whitespace-nowrap">
            <span className="flex-shrink-0">{item.summary}</span>
            {item.latestHint && <span className="ml-2.5 min-w-0 truncate text-fg-3/70">{item.latestHint}</span>}
          </span>
        ) : (
          <span className="text-left break-words">{item.summary}</span>
        )}
      </button>
      <Reveal open={open}>
        <div className="mt-1 mb-2 pl-[18px] space-y-2">
          {item.items.map((ri) => {
            const key = ri.kind === 'group' ? ri.group.id : ri.kind === 'folded' ? ri.id : (ri.message.messageId || ri.message.id);
            return <div key={key}>{renderBody(ri, false)}</div>;
          })}
        </div>
      </Reveal>
    </div>
  );
}

export const MessageList: React.FC<MessageListProps> = ({
  sessionId,
  messages,
  renderItems: renderItemsProp,
  toolResults = EMPTY_TOOL_RESULTS,
  childrenMessages = EMPTY_CHILDREN_MESSAGES,
  expandedTasks = new Set(),
  onToggleTaskExpanded,
  isLoading,
  isStreaming,
  streamingProvider: _streamingProvider,
  currentQuestionRequest,
  onAnswerQuestion,
  pendingQuestion,
  onAnswerPendingQuestion,
  onDismissPendingQuestion,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  branchLineage,
  onNavigateToSession,
  isSwitchingProvider = false,
  switchingToProvider = 'claude',
  jumpToMessageId = null,
  returnTo = null,
  onJumpHandled,
  onJumpMissing,
  onFollowLive,
  historyStart,
  newest,
  covered,
  settled,
  sends,
  onFollowing,
  inlinePermissionPrompt,
  replies,
  onPlanApprove,
  onPlanReject,
  planOutcomes = {},
  backgroundTaskStates,
  actionTrace,
  hydrationPhase,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  useSelectionClipboard(scrollContainerRef);
  const withdrawnAnswers = useWithdrawnAnswers();
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const { hasShownContent, newMessageIds } = useMessageAnimation({
    sessionId,
    messages,
    hydrationPhase,
  });

  // Messages are already normalized by normalizeForDisplay() in the hydration
  // path. tool_result-only user messages have been stripped before reaching
  // this component.
  // See docs/MESSAGE_TESTING_INFRA.md for the normalization design.
  const displayMessages = messages;
  const listMounted = displayMessages.length > 0 || !!isLoading;

  // Branch point message ID comes from the server (handles pagination correctly)
  const branchPointMessageId = branchLineage?.branchPointMessageId ?? null;

  // Build flat item list for rendering.
  // When renderItems is available, use it (includes collapsed groups).
  // Otherwise, fall back to grouping messages by type (legacy path).

  type FlatMessageItem = {
    kind: 'message';
    message: ChatMessage;
    groupIndex: number;
    groupType: 'user' | 'assistant' | 'error' | 'system';
    isFirstInGroup: boolean;
    isLastInGroup: boolean;
    providerSwitch?: { from: MessageProvider; to: MessageProvider };
  };

  type FlatGroupItem = {
    kind: 'group';
    renderItem: Extract<RenderItem, { kind: 'group' }>;
    // Provide a stable message-like shape for the block budget / scroll systems
    message: ChatMessage;
    groupIndex: number;
    groupType: 'assistant';
    isFirstInGroup: boolean;
    isLastInGroup: boolean;
  };

  type FlatFoldedItem = {
    kind: 'folded';
    renderItem: Extract<RenderItem, { kind: 'folded' }>;
    message: ChatMessage;
    groupIndex: number;
    groupType: 'assistant';
    isFirstInGroup: boolean;
    isLastInGroup: boolean;
  };

  type FlatItem = FlatMessageItem | FlatGroupItem | FlatFoldedItem;

  // Group consecutive messages by type (used for message grouping context)
  const messageGroups = useMemo(() => {
    const groups: MessageGroup[] = [];
    displayMessages.forEach((message) => {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.type === message.type) {
        lastGroup.messages.push(message);
      } else {
        groups.push({ type: message.type, messages: [message], groupIndex: groups.length });
      }
    });
    return groups;
  }, [displayMessages]);

  const flatItems: FlatItem[] = useMemo(() => {
    // When renderItems are available, use them for rendering
    if (renderItemsProp && renderItemsProp.length > 0) {
      const items: FlatItem[] = [];
      let groupIdx = 0;

      for (const ri of renderItemsProp) {
        if (ri.kind === 'message') {
          const { message } = ri;
          if (message.type === 'assistant' && Array.isArray(message.content) && message.content.length > 0 && message.content.every(isBlankText)) continue;
          items.push({
            kind: 'message',
            message: ri.message,
            groupIndex: groupIdx++,
            groupType: ri.message.type as 'user' | 'assistant' | 'error' | 'system',
            isFirstInGroup: true,
            isLastInGroup: true,
          });
        } else if (ri.kind === 'folded') {
          // A coordinator's folded machinery — synthetic ChatMessage as for groups
          const syntheticMessage: ChatMessage = {
            id: ri.id,
            messageId: ri.id,
            type: 'assistant',
            content: ri.summary,
            timestamp: ri.items[0]?.kind === 'message' ? ri.items[0].message.timestamp : new Date(0).toISOString(),
            provider: 'claude',
          };
          items.push({
            kind: 'folded',
            renderItem: ri,
            message: syntheticMessage,
            groupIndex: groupIdx++,
            groupType: 'assistant',
            isFirstInGroup: true,
            isLastInGroup: true,
          });
        } else {
          // Collapsed group — create a synthetic ChatMessage for the systems
          // that expect one (animations, scroll, block budget)
          const syntheticMessage: ChatMessage = {
            id: ri.group.id,
            messageId: ri.group.id,
            type: 'assistant',
            content: ri.group.summary,
            timestamp: ri.group.timestamp,
            provider: 'claude',
          };
          items.push({
            kind: 'group',
            renderItem: ri,
            message: syntheticMessage,
            groupIndex: groupIdx++,
            groupType: 'assistant',
            isFirstInGroup: true,
            isLastInGroup: true,
          });
        }
      }

      return items;
    }

    // Fallback: build from messages (no grouping)
    const items: FlatItem[] = [];
    let lastAssistantProvider: MessageProvider | undefined;

    messageGroups.forEach((group, groupIndex) => {
      group.messages.forEach((message, messageIndex) => {
        const isLastInGroup = messageIndex === group.messages.length - 1;

        const explicitProvider = message.provider === 'claude' || message.provider === 'codex'
          ? message.provider
          : undefined;
        let providerSwitch: { from: MessageProvider; to: MessageProvider } | undefined;
        if (message.type === 'assistant') {
          const currentAssistantProvider = explicitProvider || lastAssistantProvider;
          if (
            currentAssistantProvider
            && lastAssistantProvider
            && currentAssistantProvider !== lastAssistantProvider
          ) {
            providerSwitch = { from: lastAssistantProvider, to: currentAssistantProvider };
          }
          if (currentAssistantProvider) {
            lastAssistantProvider = currentAssistantProvider;
          }
        }

        items.push({
          kind: 'message',
          message,
          groupIndex,
          groupType: group.type,
          isFirstInGroup: messageIndex === 0,
          isLastInGroup,
          providerSwitch,
        });
      });
    });

    return items;
  }, [renderItemsProp, messageGroups]);

  // Reverse the items for column-reverse display
  // (newest at bottom visually, but first in DOM with column-reverse)
  const reversedItems = useMemo(() => [...flatItems].reverse(), [flatItems]);

  // Detect rendering order anomalies (visual DOM order ≠ data order)
  const expectedMessageOrder = useMemo(
    () => flatItems.map(item => item.message.messageId || item.message.id),
    [flatItems],
  );
  useRenderOrderDetector({
    conversationId: sessionId ?? null,
    expectedOrder: expectedMessageOrder,
    containerRef: scrollContainerRef,
    isStreaming,
    actionTrace,
  });

  const { showJumpToLatest, unseenCount, handleJumpToLatest, following, unpark, offerLatest } = useScrollManagement({
    listMounted,
    sessionId,
    messages,
    isStreaming,
    scrollContainerRef,
    onFollowLive,
    historyStart,
    newest,
    covered,
    settled,
    sends,
    jumping: jumpToMessageId !== null,
  });
  useEffect(() => { onFollowing?.(following); }, [following, onFollowing]);

  const {
    visibleCount,
    visibleReversedItems,
    hasInternalMore,
    setBlockBudget,
  } = useBlockBudget({
    listMounted,
    sessionId,
    reversedItems,
    hasMore,
    isLoadingMore,
    onLoadMore,
    topSentinelRef,
    scrollContainerRef,
    hydrationPhase,
    initialBudget: BLOCK_BUDGET_BASE,
    budgetStep: BLOCK_BUDGET_STEP,
    keepShownRows: !following,
  });

  useJumpToMessage({
    jumpToMessageId,
    reversedItems,
    visibleCount,
    setBlockBudget,
    scrollContainerRef,
    onJumpHandled,
    onJumpMissing,
    blockBudgetStep: BLOCK_BUDGET_STEP,
    unpark,
    returnTo,
    onReturned: offerLatest,
  });

  // One render item's body, without the thread's column wrapper: used for
  // top-level rows and again for the rows inside a coordinator's fold.
  const renderBody = useCallback((ri: RenderItem, isStreamingMessage: boolean): React.ReactNode => {
    if (ri.kind === 'group') {
      return (
        <ErrorBoundary name="CollapsedGroup">
          <CollapsedToolGroup group={ri.group} temporalState={ri.temporalState} />
        </ErrorBoundary>
      );
    }
    if (ri.kind === 'folded') {
      return (
        <ErrorBoundary name="FoldedMachinery">
          <FoldedMachineryRow item={ri} renderBody={renderBody} />
        </ErrorBoundary>
      );
    }
    return (
      <ErrorBoundary name="Message">
        <MessageItem
          message={ri.message}
          toolResults={toolResults}
          childrenMessages={childrenMessages}
          expandedTasks={expandedTasks}
          onToggleTaskExpanded={onToggleTaskExpanded}
          isFirstInGroup={true}
          isLastInGroup={true}
          isStreaming={isStreamingMessage}
          currentQuestionRequest={currentQuestionRequest}
          onAnswerQuestion={onAnswerQuestion}
          onPlanApprove={onPlanApprove}
          onPlanReject={onPlanReject}
          planOutcomes={planOutcomes}
          backgroundTaskStates={backgroundTaskStates}
          reactable
        />
      </ErrorBoundary>
    );
  }, [toolResults, childrenMessages, expandedTasks, onToggleTaskExpanded, currentQuestionRequest, onAnswerQuestion, onPlanApprove, onPlanReject, planOutcomes, backgroundTaskStates]);

  const renderItem = useCallback((item: FlatItem) => {
    const resolvedMessageId = item.message.messageId || item.message.id;
    const messageKey = resolvedMessageId;

    // Collapsed group or a coordinator's fold
    if (item.kind === 'group' || item.kind === 'folded') {
      return (
        <div key={messageKey} className="w-full flex justify-center" data-message-id={messageKey}>
          <div className={`w-full max-w-3xl px-4 ${item.kind === 'folded' ? 'py-1' : 'py-2'}`}>
            {renderBody(item.renderItem, false)}
          </div>
        </div>
      );
    }

    // Regular message
    const isBranchPoint = branchPointMessageId !== null && branchPointMessageId === resolvedMessageId;
    const staggerIndex = newMessageIds.get(messageKey);
    const isNewMessage = staggerIndex !== undefined;
    const isAssistant = item.groupType === 'assistant';
    const applyMessageAnimation = isNewMessage && !isAssistant;
    const isCompactionMessage = isCompactionBoundaryMessage(item.message);
    const isWorkerMessage = isWorkerEventMessage(item.message);
    const feedbackProposal = item.message.type === 'system' && item.message.systemSubtype === 'feedback' ? item.message.feedbackProposal : undefined;
    const decision = item.message.type === 'system' && item.message.systemSubtype === 'decision' ? item.message.decision : undefined;
    const explain = item.message.type === 'system' && item.message.systemSubtype === 'explain' ? item.message.explain : undefined;
    if (item.message.decisionAnswer && withdrawnAnswers.has(item.message.decisionAnswer.inboxId)) return null;
    const isStreamingMessage = isStreaming && isAssistant;

    return (
      <div
        key={messageKey}
        className={`w-full flex justify-center ${applyMessageAnimation ? 'animate-message-in' : ''}`}
        style={applyMessageAnimation && staggerIndex !== undefined && staggerIndex > 0 ? { animationDelay: `${staggerIndex * 120}ms` } : undefined}
        data-message-id={messageKey}
      >
        <div className="w-full max-w-3xl px-4 py-2">
          {isCompactionMessage ? (
            <CompactionDivider
              trigger={item.message.compactMetadata?.trigger}
              preTokens={item.message.compactMetadata?.preTokens}
              postTokens={item.message.compactMetadata?.postTokens}
              durationMs={item.message.compactMetadata?.durationMs}
              costUsd={item.message.compactMetadata?.costUsd}
            />
          ) : decision ? (
            <ErrorBoundary name="Decision">
              <DecisionAskCard decision={decision} />
            </ErrorBoundary>
          ) : explain ? (
            <ErrorBoundary name="Explain">
              <ExplainCard explain={explain} />
            </ErrorBoundary>
          ) : feedbackProposal ? (
            <ErrorBoundary name="FeedbackProposal">
              <FeedbackProposalCard proposal={feedbackProposal} timestamp={item.message.timestamp} onNavigateToSession={onNavigateToSession} />
            </ErrorBoundary>
          ) : item.message.systemSubtype === 'dismissal' ? (
            <DismissalLine message={item.message} />
          ) : isWorkerMessage ? (
            <ErrorBoundary name="WorkerEvent">
              <WorkerEventBlock message={item.message} onNavigateToSession={onNavigateToSession} />
            </ErrorBoundary>
          ) : (
            <ErrorBoundary name="Message">
              <MessageItem
                message={item.message}
                toolResults={toolResults}
                childrenMessages={childrenMessages}
                expandedTasks={expandedTasks}
                onToggleTaskExpanded={onToggleTaskExpanded}
                isFirstInGroup={item.isFirstInGroup}
                isLastInGroup={item.isLastInGroup}
                isStreaming={isStreamingMessage}
                isBeingWritten={isStreamingMessage && item === reversedItems[0]}
                currentQuestionRequest={currentQuestionRequest}
                onAnswerQuestion={onAnswerQuestion}
                onPlanApprove={onPlanApprove}
                onPlanReject={onPlanReject}
                planOutcomes={planOutcomes}
                backgroundTaskStates={backgroundTaskStates}
                reactable
              />
            </ErrorBoundary>
          )}
          {isBranchPoint && branchLineage && onNavigateToSession && (
            <div
              data-testid="branch-point-indicator"
              data-branch-turn={branchLineage.atTurn}
              className="flex items-center gap-2 mt-3 mb-1 py-2 text-[12.5px] text-fg-3 border-t border-b border-line"
            >
              <GitBranch size={13} className="text-fg-3" />
              <span>
                Branched from{' '}
                <button
                  onClick={() => onNavigateToSession(branchLineage.parentSessionId)}
                  className="text-fg-2 hover:text-fg hover:underline cursor-pointer"
                >
                  parent session
                </button>
                {' '}at turn {branchLineage.atTurn}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }, [renderBody, toolResults, childrenMessages, expandedTasks, onToggleTaskExpanded, isStreaming, reversedItems, currentQuestionRequest, onAnswerQuestion, branchPointMessageId, branchLineage, onNavigateToSession, newMessageIds, onPlanApprove, onPlanReject, planOutcomes, backgroundTaskStates, withdrawnAnswers]);

  if (!listMounted) {
    return (
      <div className="flex-1 flex flex-col justify-end relative bg-background scrollbar-auto-hide overflow-hidden">
        <div className="relative z-10 w-full flex justify-center p-8">
          <div className="w-full max-w-3xl px-4">
            {!isStreaming && !inlinePermissionPrompt && (
              <div className="text-center text-muted-foreground animate-message-in">
                <p>No messages yet. Start by typing a message below.</p>
              </div>
            )}
            {inlinePermissionPrompt && (
              <div className="py-1">
                {inlinePermissionPrompt}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <SkillConversationContext.Provider value={sessionId}>
    <div
      className={`flex-1 min-h-0 relative bg-background transition-opacity duration-300 ease-out ${
        hasShownContent ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        ref={scrollContainerRef}
        data-testid="message-list"
        className={`h-full min-h-0 relative overflow-y-auto overflow-x-hidden [overflow-anchor:none] bg-background scrollbar-auto-hide ${returnTo ? 'opacity-0' : ''}`}
      >
        {/* Reverse only the rows. The viewport scrolls from the top, so output
            below the reader cannot interfere with native touch scrolling. */}
        <div className="flex flex-col-reverse min-h-full pb-[var(--lattice-dock-tab-h,0px)]">
          {/* Provider switching indicator - shows immediately when switch is in flight */}
          {isSwitchingProvider && (
            <div className="w-full flex justify-center py-3">
              <div className="flex items-center gap-2 text-xs text-fg-3 animate-pulse">
                <span>Switching to {switchingToProvider}...</span>
              </div>
            </div>
          )}
          {/* Thinking indicator - first child in flex-col-reverse = visual bottom, in flow after all messages.
              Always rendered (when there are messages) so it can animate out smoothly instead of
              being yanked from the DOM. Uses grid row transition for smooth height collapse. */}

          {/* Codex, and Claude Code asking its own question, stay active while waiting for an answer; other questions render after streaming stops. */}
          {(!isStreaming || _streamingProvider === 'codex' || pendingQuestion?.id.startsWith(CLAUDE_QUESTION_ID_PREFIX)) && pendingQuestion && onAnswerPendingQuestion && (
            <div className="w-full flex justify-center relative z-10">
              <div className="w-full max-w-3xl px-4 py-2">
                <ErrorBoundary name="PendingQuestion">
                  <AskUserQuestionTool
                    input={{ questions: pendingQuestion.questions }}
                    result=""
                    questionId={pendingQuestion.id}
                    onAnswer={onAnswerPendingQuestion}
                    onDismiss={onDismissPendingQuestion}
                  />
                </ErrorBoundary>
              </div>
            </div>
          )}

          {inlinePermissionPrompt && (
            <div className="w-full flex justify-center relative z-10">
              <div className="w-full max-w-3xl px-4 py-2">
                {inlinePermissionPrompt}
              </div>
            </div>
          )}

          {replies && (
            <div className="w-full flex justify-center relative z-10">
              <div className="w-full max-w-3xl px-4 pb-1">{replies}</div>
            </div>
          )}

          {/* Messages - rendered in reverse order, displayed bottom-to-top via column-reverse */}
          {visibleReversedItems.map(item => renderItem(item))}

          {/* Loading indicator for initial load */}
          {isLoading && displayMessages.length === 0 && (
            <div className="flex items-center justify-center p-8 relative z-10">
              <div className="flex gap-1">
                <span className="w-1 h-1 bg-fg-3 rounded-full animate-bounce [animation-delay:-0.32s]" />
                <span className="w-1 h-1 bg-fg-3 rounded-full animate-bounce [animation-delay:-0.16s]" />
                <span className="w-1 h-1 bg-fg-3 rounded-full animate-bounce" />
              </div>
            </div>
          )}

          {/* Keep the history sentinel the same height during a fetch. A taller
              spinner would require a scroll correction during the first swipe. */}
          {(hasInternalMore || isLoadingMore) && (
            <div ref={isLoadingMore ? null : topSentinelRef} className="h-1 w-full shrink-0 relative">
              {isLoadingMore && (
                <div className="absolute inset-x-0 top-0 flex justify-center gap-1 pointer-events-none">
                  <span className="w-1 h-1 bg-fg-3 rounded-full animate-bounce [animation-delay:-0.32s]" />
                  <span className="w-1 h-1 bg-fg-3 rounded-full animate-bounce [animation-delay:-0.16s]" />
                  <span className="w-1 h-1 bg-fg-3 rounded-full animate-bounce" />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {showJumpToLatest && (
        <div className="pointer-events-none absolute bottom-[calc(1rem+var(--lattice-dock-tab-h,0px))] left-0 right-0 z-20 flex justify-center">
          <div className="w-full max-w-3xl px-4 flex justify-end pointer-events-none">
            <button
              data-testid="jump-to-latest"
              onClick={handleJumpToLatest}
              aria-label={unseenCount > 0 ? `Jump to latest, ${unseenCount} new` : 'Jump to latest'}
              className={`pointer-events-auto relative w-8 h-8 flex items-center justify-center rounded-full bg-surface-2 border border-line-2 shadow-md hover:text-fg transition-colors cursor-pointer ${unseenCount > 0 ? 'text-fg' : 'text-fg-2'}`}
            >
              <ArrowDown size={15} />
              {unseenCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 flex items-center justify-center rounded-full bg-surface-2 border border-line-2 text-accent text-[10px] leading-none font-semibold tabular-nums">
                  {unseenCount > 99 ? '99+' : unseenCount}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

    </div>
    </SkillConversationContext.Provider>
  );
};
