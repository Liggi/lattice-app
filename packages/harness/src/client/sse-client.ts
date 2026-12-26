import type { SessionEvent } from '../protocol/events.js'
import { getBytes, getLines, getMessages } from './sse-parser.js'

/** Metadata sent by the server after SSE replay to indicate whether older
 *  events were clipped (scoped to the most recent turn). */
export interface ReplayMeta {
  /** True when the server only replayed the most recent turn's events. */
  scoped: boolean
  /** True when the server declared a reset: the client's reconnect cursor was
   *  incoherent (past the stored tail, or a gap too large to replay), so this
   *  response is a tail-window rebuild, not an incremental resume. The client
   *  must clear existing event state before applying the replay. */
  reset?: boolean
  /** Total number of events available for this session. */
  totalEvents: number
  /** Number of events actually sent in the replay. */
  replayedCount: number
}

/**
 * Why there is no connection: the server ended it, nothing arrived for too
 * long, it broke, a new one could not be opened, or it was replaced because the
 * page woke or the device came back online.
 */
export type DisconnectCause = 'closed' | 'silent' | 'broken' | 'unreachable' | 'woke' | 'online'

export interface SSEClientOptions {
  url: string
  onEvent: (event: SessionEvent) => void
  onConnected: () => void
  /** A connection was lost, or an attempt to open one failed. */
  onDisconnected: (cause: DisconnectCause) => void
  onReset: () => void
  onError: (message: string) => void
  getLastSeq: () => number
  /** Called when the server sends replay metadata after the initial SSE replay.
   *  Use `meta.scoped` to decide whether to proactively fetch older history. */
  onReplayMeta?: (meta: ReplayMeta) => void
}

const INITIAL_RETRY_MS = 1000
const MAX_RETRY_MS = 30_000
const MAX_RETRIES = 10

/**
 * If no data (events or heartbeats) arrives within this window, assume the
 * connection is dead and force a reconnect. The server sends heartbeat
 * comments every 10s, so 25s ≈ 2.5× the interval — generous enough to
 * tolerate network jitter, tight enough to catch zombie connections from
 * sleep/wake cycles or network switches. It covers opening a connection too:
 * a request sent as the network goes away can otherwise hang for minutes.
 */
const HEARTBEAT_TIMEOUT_MS = 25_000

/**
 * Manages an SSE connection with automatic reconnection and tab visibility handling.
 */
export class SSEClient {
  private controller: AbortController | null = null
  private options: SSEClientOptions
  private running = false
  private looping = false
  private visibilityHandler: (() => void) | null = null
  private onlineHandler: (() => void) | null = null
  private connectionEstablished = false
  /** Wall-clock time of the last byte received. The heartbeat watchdog
   *  can't be trusted across a background freeze — timers don't run while
   *  the page is frozen — so the visibility handler checks this instead. */
  private lastDataAt = 0
  /** Set by whichever of this client's own checks ends a connection. */
  private endedBy: DisconnectCause | null = null
  /** Ends the wait before the next attempt; null while not waiting. */
  private retryNow: (() => void) | null = null

  constructor(options: SSEClientOptions) {
    this.options = options
  }

  /** Start the SSE connection with reconnection and tab visibility handling. */
  start(): void {
    if (this.running) return
    this.running = true
    this.connectLoop()
    this.setupVisibilityHandler()
  }

  /** Stop the SSE connection and all reconnection attempts. */
  stop(): void {
    this.running = false
    this.looping = false
    this.controller?.abort()
    this.controller = null
    this.retryNow?.()
    this.teardownVisibilityHandler()
  }

  private async connectLoop(): Promise<void> {
    if (this.looping) return
    this.looping = true

    try {
      let attempt = 0

      while (this.running) {
        this.connectionEstablished = false
        this.endedBy = null
        this.lastDataAt = Date.now()
        this.controller = new AbortController()
        let cause: DisconnectCause = 'closed'

        try {
          const result = await this.connect(this.controller.signal)

          if (result === 'no_session') {
            // Server has no session — this can happen after a deploy (server
            // restarted, in-memory harness state lost). Retry with backoff
            // instead of giving up — the session may be recreated when the
            // daemon reconnects or the user sends a message.
            //
            // No onDisconnected() needed here — connect() only fires
            // onConnected() after receiving a non-reset message, so for
            // no_session responses, onConnected() was never called.
            attempt++
            if (attempt >= MAX_RETRIES) {
              this.running = false
              return
            }
            await this.waitToRetry(attempt)
            continue
          }

          // Clean disconnect (server closed normally) — reset attempt counter
          attempt = 0
        } catch (err) {
          if (!this.running) return

          // Tab hidden — don't burn retries in the background.
          // The visibility handler restarts the loop when the tab returns.
          if (typeof document !== 'undefined' && document.hidden) {
            return
          }

          cause = this.whyEnded()

          // Connection was healthy before interruption (e.g. heartbeat
          // timeout, network glitch mid-stream) — not a sign of a broken
          // server, so forgive the error instead of accumulating retries.
          // Nor is one this client gave up on because the network changed.
          if (this.connectionEstablished || cause === 'woke' || cause === 'online') {
            attempt = 0
          } else {
            attempt++
          }

          if (attempt >= MAX_RETRIES) {
            this.options.onError(`Connection failed after ${MAX_RETRIES} retries`)
            this.running = false
            return
          }
        }

        if (this.running) {
          this.options.onDisconnected(cause)
          // The first attempt after a working connection goes out at once.
          if (attempt > 0) await this.waitToRetry(attempt)
        }
      }
    } finally {
      this.looping = false
    }
  }

  private whyEnded(): DisconnectCause {
    return this.endedBy ?? (this.connectionEstablished ? 'broken' : 'unreachable')
  }

  /** Waits 1s after the first failure and twice as long after each one more. */
  private waitToRetry(attempt: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.retryNow = null
        resolve()
      }
      const timer = setTimeout(done, Math.min(INITIAL_RETRY_MS * 2 ** (attempt - 1), MAX_RETRY_MS))
      this.retryNow = done
    })
  }

  private async connect(signal: AbortSignal): Promise<'ok' | 'no_session'> {
    const afterSeq = this.options.getLastSeq()
    const url = `${this.options.url}?after=${afterSeq}`

    // Heartbeat timeout: if the server stops sending data (heartbeats or
    // events), the TCP connection may be zombie (sleep/wake, network switch).
    // Abort to trigger a reconnect via the connectLoop catch handler.
    let heartbeatTimer: ReturnType<typeof setTimeout> | null = null
    const resetHeartbeat = () => {
      if (heartbeatTimer) clearTimeout(heartbeatTimer)
      heartbeatTimer = setTimeout(() => {
        this.endedBy = 'silent'
        this.controller?.abort()
      }, HEARTBEAT_TIMEOUT_MS)
    }
    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        clearTimeout(heartbeatTimer)
        heartbeatTimer = null
      }
    }

    // Don't fire onConnected() eagerly on HTTP 200 — the server may
    // immediately send a no_session reset and close the stream. Firing
    // onConnected then onDisconnected in rapid succession causes a
    // visible Connected→Idle flash. Instead, defer until we receive the
    // first real (non-reset) event, proving the session actually exists.
    let connectedFired = false
    let gotNoSession = false

    resetHeartbeat()
    try {
      const response = await fetch(url, {
        headers: { Accept: 'text/event-stream' },
        signal,
      })

      if (!response.ok) {
        throw new Error(`SSE connect failed: ${response.status}`)
      }

      if (!response.body) {
        throw new Error('SSE response has no body')
      }

      await getBytes(
        response.body,
        getLines(
          getMessages(
            () => {}, // onId — we track seq ourselves
            () => {}, // onRetry — we manage our own retry logic
            (msg) => {
              this.lastDataAt = Date.now()
              resetHeartbeat()

              if (msg.event === 'reset') {
                try {
                  const parsed = msg.data ? JSON.parse(msg.data) as { reason?: string } : {}
                  if (parsed.reason === 'no_session') {
                    gotNoSession = true
                  }
                } catch { /* non-JSON reset data */ }
                this.options.onReset()
                return
              }
              // Any non-reset message (including empty messages from server
              // comments like `: ok`) proves the session exists. Fire
              // onConnected once, before processing the event data.
              if (!connectedFired) {
                connectedFired = true
                this.connectionEstablished = true
                this.options.onConnected()
              }
              // Replay metadata — server signals whether older events were
              // clipped. Not a session event, so don't dispatch to onEvent.
              if (msg.event === 'replay_meta') {
                if (msg.data && this.options.onReplayMeta) {
                  try {
                    this.options.onReplayMeta(JSON.parse(msg.data) as ReplayMeta)
                  } catch { /* skip */ }
                }
                return
              }
              if (!msg.data) return
              try {
                const event = JSON.parse(msg.data) as SessionEvent
                this.options.onEvent(event)
              } catch {
                // Malformed SSE data — skip
              }
            },
          ),
        ),
      )
    } finally {
      clearHeartbeat()
    }

    return gotNoSession ? 'no_session' : 'ok'
  }

  private setupVisibilityHandler(): void {
    if (typeof document === 'undefined') return

    this.visibilityHandler = () => {
      if (document.hidden) {
        // Tab hidden — proactively disconnect. The connectLoop exits
        // when it sees document.hidden, preserving the retry budget.
        this.controller?.abort()
      } else {
        // The connection may have died while the page was frozen (phone
        // backgrounding kills the TCP stream without erroring the fetch). The
        // heartbeat watchdog's timer was frozen too, so check the clock.
        this.connectNow(Date.now() - this.lastDataAt > HEARTBEAT_TIMEOUT_MS ? 'woke' : null)
      }
    }
    // Whatever was open belonged to the network the device has left.
    this.onlineHandler = () => { if (!document.hidden) this.connectNow('online') }

    document.addEventListener('visibilitychange', this.visibilityHandler)
    globalThis.addEventListener?.('online', this.onlineHandler)
  }

  /** Tries now rather than after the current wait, even if it had given up. `replace` says why an open connection should go too. */
  private connectNow(replace: DisconnectCause | null): void {
    if (!this.looping) {
      this.running = true
      void this.connectLoop()
    } else if (this.retryNow) {
      this.retryNow()
    } else if (replace) {
      this.endedBy = replace
      this.controller?.abort()
    }
  }

  private teardownVisibilityHandler(): void {
    if (this.visibilityHandler) document.removeEventListener('visibilitychange', this.visibilityHandler)
    if (this.onlineHandler) globalThis.removeEventListener?.('online', this.onlineHandler)
    this.visibilityHandler = null
    this.onlineHandler = null
  }
}
