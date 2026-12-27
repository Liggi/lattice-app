export type {
  SessionEvent,
  EventType,
  ContentBlock,
  ResultBlock,
  TextBlock,
  ThinkingBlock,
  ToolUseBlock,
  ToolResultBlock,
  Base64Source,
  ImageBlock,
  DocumentBlock,
  AttachmentBlock,
  RunStartData,
  RunReadyData,
  RunEndData,
  StopRequestedData,
  LostTask,
  RunErrorData,
  ContentData,
  ResultData,
  TurnEndData,
  TurnError,
  TurnFailure,
  ContextCompactionData,
  ContextUnsavedData,
  ContextCompactionPhase,
  InputSentData,
  PastedSpan,
  TaskStartedData,
  TaskUpdatedData,
  TaskNotificationData,
  ApiUsage,
  TurnUsageData,
} from './events.js'

export { EVENT_TYPES, TURN_FAILURES, turnFailure, ATTACHMENTS_EXTRA_KEY, attachmentBlocksFromExtra, PASTES_EXTRA_KEY, parsePastedSpans, pastedSpansFromExtra, SKILL_REQUESTS_EXTRA_KEY, COMMAND_START_EXTRA_KEY } from './events.js'

export { deriveStatus, isDeliberateStop, deriveActivity, deriveProcessAlive, deriveUsage, deriveBackgroundTasks, deriveBackgroundTaskStates, deriveUnfinishedTasks, hasRunningBackgroundTasks, deriveScheduledWakeup, derivePlanOutcomes } from './derive.js'
export type { Status, Activity, TurnUsage, BackgroundTask, BackgroundTaskState, DerivedScheduledWakeup } from './derive.js'

export { createRunScopedCoalescer } from './coalesce.js'
export type { RunScopedCoalescer, RunScopedCoalescerOptions } from './coalesce.js'

export { classifyTool, groupEvents, isCollapsedGroup, extractSubagentChildren, detectPendingMessages } from './classify/index.js'
export type {
  ToolClassification,
  ToolCategory,
  CollapsedGroup,
  GroupedEvent,
  SubagentExtraction,
  PendingMessage,
  ConsumedMessage,
  PendingMessageDetection,
} from './classify/index.js'
