export { useSession, MAX_CLIENT_EVENTS } from './use-session.js'
export { isRefusal, refusal, RefusedError } from './refusal.js'
export type { SessionHandle, SessionOptions, HistoryPage, ActionTraceEntry, HydrationPhase } from './use-session.js'

export { SSEClient } from './sse-client.js'
export type { SSEClientOptions, ReplayMeta, DisconnectCause } from './sse-client.js'
