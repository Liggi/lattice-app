import { sendBrowserIncident } from './browser-incidents'
import { sendClientTelemetry } from './client-telemetry'
import { likelyPlatform, type LikelyPlatform } from '../utils/likely-platform'

type ApiOutcomeStatus = 'success' | 'slow' | 'http_error' | 'failed' | 'timeout' | 'replaced' | 'lost_in_reload'

interface PendingApiRequest {
  id: string
  method: string
  path: string
  timeoutMs: number
  startedAtMs: number
  /** Sent so that it outlives the page, as a new or resumed conversation is. */
  keepalive: boolean
}

interface RecentApiOutcome {
  at: string
  status: ApiOutcomeStatus
  method: string
  path: string
  durationMs: number
  timeoutMs: number
  error?: string
  /**
   * The request's timer fired long after its budget — the signature of a
   * suspended tab (timers freeze, then all fire at once on wake), not a
   * network or server fault. Kept in telemetry for honesty, excluded from
   * stall detection. Live example 2026-08-28: a wake burst reported
   * durationMs ≈ 79 minutes against 30s budgets.
   */
  suspectedTabSuspension?: boolean
}

/**
 * The app's activity stream (ActivityStreamContext), as far as this page can
 * tell. Times and counts only: never what it carried, or about whom.
 */
interface ActivityStream {
  /** When the current connection opened; null while there is none. */
  openedAtMs: number | null
  /** When anything last arrived, pings included, on this connection or an earlier one. */
  lastEventAtMs: number | null
  /** When a connection was last lost, or replaced because it might be dead. */
  lostAtMs: number | null
  /** Tries that have failed since it was last open. */
  failedAttempts: number
}

/** A reload this app has started, to move its page onto a newer build. */
interface UpdateReload {
  /** Read once, as it starts: a closing page can describe its browser differently. */
  likelyPlatform: LikelyPlatform
  /** Connections lost since: failures after all if the page turns out to have stayed. */
  lost: Array<{ outcome: RecentApiOutcome; report: (lateMs: number) => void }>
}

interface StallTrigger {
  source: 'api'
  reason: string
  method?: string
  path?: string
  status?: ApiOutcomeStatus
}

export const SUSPECTED_TAB_NETWORK_STALL_EVENT = 'lattice:suspected-tab-network-stall'

/**
 * A timeout should fire at ≈ its budget. A duration that overshoots by
 * minutes means the timer did not run on schedule — the tab was suspended
 * and every pending request fired at once on wake. Exported so the request
 * layer can stamp the same verdict onto the telemetry it ships to the
 * server: without it, the server log (and `pnpm warn-audit`) cannot tell a
 * wake burst from a real outage. Live example 2026-08-28 15:22 UTC: 32
 * "timeouts" in two seconds reporting 166–360s against 20–30s budgets.
 */
export function isSuspectedTabSuspension(durationMs: number, timeoutMs: number): boolean {
  return durationMs > timeoutMs * 3 && durationMs - timeoutMs > 60_000
}

const RECENT_OUTCOME_WINDOW_MS = 20_000
const STALL_INCIDENT_COOLDOWN_MS = 60_000
const MAX_RECENT_OUTCOMES = 40
const MAX_PENDING_REQUESTS_IN_INCIDENT = 12
/**
 * How long the page has to go before the connections lost since the reload
 * started are reported as failures. The slowest of 44 phone reloads timed from the
 * logs of 20-24 Dec 2026 took 2.1s. Shorter than the outcome window, so that
 * they still count towards a stall.
 */
const UPDATE_RELOAD_LIMIT_MS = 10_000

class NetworkHealthMonitor {
  private pendingRequests = new Map<string, PendingApiRequest>()
  private recentOutcomes: RecentApiOutcome[] = []
  private stream: ActivityStream | null = null
  private pageLeavingAtMs: number | null = null
  private updateReload: UpdateReload | null = null
  private lastStallIncidentAtMs = 0
  private requestCounter = 0

  constructor() {
    // Reloading or leaving a page fails every request in flight while the page
    // still counts as visible, which reads exactly like a stall. The browser
    // fires this first, except for Safari's Back button; iOS never fires it.
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => { this.pageLeavingAtMs = Date.now() })
    }
  }

  beginApiRequest(input: {
    method: string
    path: string
    timeoutMs: number
    keepalive?: boolean
  }): string {
    const id = `req-${Date.now().toString(36)}-${this.requestCounter++}`
    this.pendingRequests.set(id, {
      id,
      method: input.method,
      path: input.path,
      timeoutMs: input.timeoutMs,
      startedAtMs: Date.now(),
      keepalive: input.keepalive ?? false,
    })
    return id
  }

  finishApiRequest(
    requestId: string,
    input: {
      status: ApiOutcomeStatus
      durationMs: number
      error?: string
      method: string
      path: string
      timeoutMs: number
    }
  ): RecentApiOutcome {
    this.pendingRequests.delete(requestId)

    const suspectedTabSuspension = isSuspectedTabSuspension(input.durationMs, input.timeoutMs)

    const outcome: RecentApiOutcome = {
      at: new Date().toISOString(),
      status: input.status,
      method: input.method,
      path: input.path,
      durationMs: input.durationMs,
      timeoutMs: input.timeoutMs,
      error: input.error,
      ...(suspectedTabSuspension ? { suspectedTabSuspension } : {}),
    }
    this.pushOutcome(outcome)
    this.checkForStall(outcome)
    return outcome
  }

  /**
   * Finishes a request whose connection was lost, and has `report` log it.
   * While the app is reloading its own page it is recorded as lost in that
   * instead, and reported only if the page stays. Only a lost connection can
   * be the reload's doing: timeouts and error replies go to finishApiRequest.
   */
  failApiRequest(
    requestId: string,
    input: { durationMs: number; error: string; method: string; path: string; timeoutMs: number },
    report: (lateMs: number) => void,
  ): void {
    const reload = this.updateReload
    if (!reload) {
      this.finishApiRequest(requestId, { ...input, status: 'failed' })
      report(0)
      return
    }
    const { method, path, durationMs } = input
    // Reads and writes apart, so that many of one never use up the other's share of the log.
    this.recordUpdateReload(reload, method === 'GET' ? 'api-read-lost-in-reload' : 'api-write-lost-in-reload', {
      method, path, durationMs, keepalive: this.pendingRequests.get(requestId)?.keepalive ?? false,
    })
    reload.lost.push({ outcome: this.finishApiRequest(requestId, { ...input, status: 'lost_in_reload' }), report })
  }

  /**
   * Call just before reloading the page onto a newer build. Records it now,
   * because the page may not get another chance: an alert as it closes is
   * enough. So this says what was in flight, not that the build loaded.
   */
  beginUpdateReload(): void {
    if (this.updateReload) return
    const reload: UpdateReload = { likelyPlatform: likelyPlatform(), lost: [] }
    this.updateReload = reload
    setTimeout(() => { this.pageStayed(reload) }, UPDATE_RELOAD_LIMIT_MS)
    // Writes first: the server keeps 20 of a list.
    const inFlight = [...this.pendingRequests.values()].sort((a, b) => Number(a.method === 'GET') - Number(b.method === 'GET'))
    this.recordUpdateReload(reload, 'page-update-reload', {
      inFlightCount: inFlight.length,
      inFlight: inFlight.map(({ method, path, keepalive }) => ({ method, path, keepalive })),
    })
  }

  private pageStayed(reload: UpdateReload): void {
    const { lost } = reload
    this.updateReload = null
    this.recordUpdateReload(reload, 'page-update-reload-stayed', { lostCount: lost.length })
    for (const { outcome } of lost) outcome.status = 'failed'
    for (const { outcome, report } of lost) {
      this.checkForStall(outcome)
      report(Date.now() - Date.parse(outcome.at))
    }
  }

  /**
   * These say what the page saw, not what became of a request. The server can
   * have acted on one whose connection was lost, and Chrome loses the page's
   * end of keepalive requests that the server goes on to answer. Each says
   * what the page probably runs on, since any one may be all that arrives.
   */
  private recordUpdateReload({ likelyPlatform }: UpdateReload, event: string, details: Record<string, unknown>): void {
    // 'warn' because the server does not keep anything milder.
    sendClientTelemetry({ component: 'PageUpdate', event, severity: 'warn', details: { likelyPlatform, ...details } })
  }

  private checkForStall({ status, method, path, suspectedTabSuspension }: RecentApiOutcome): void {
    if ((status !== 'timeout' && status !== 'failed') || suspectedTabSuspension) return
    this.maybeReportSuspectedStall({
      source: 'api',
      reason: status === 'timeout' ? 'request-timeout' : 'request-failed',
      method,
      path,
      status,
    })
  }

  // The stream is only ever described in a report that failing requests cause.
  // It causes none itself, so losing it adds nothing to the log.

  noteStreamConnecting(): void {
    this.stream ??= { openedAtMs: null, lastEventAtMs: null, lostAtMs: null, failedAttempts: 0 }
    this.endStreamConnection(this.stream)
  }

  noteStreamOpen(): void {
    if (!this.stream) return
    this.stream.openedAtMs = Date.now()
    this.stream.failedAttempts = 0
  }

  noteStreamEvent(): void {
    if (this.stream) this.stream.lastEventAtMs = Date.now()
  }

  noteStreamError(): void {
    if (this.stream && !this.endStreamConnection(this.stream)) this.stream.failedAttempts += 1
  }

  noteStreamClosed(): void {
    this.stream = null
  }

  /** False when there was no open connection to end. */
  private endStreamConnection(stream: ActivityStream): boolean {
    if (stream.openedAtMs === null) return false
    stream.openedAtMs = null
    stream.lostAtMs = Date.now()
    return true
  }

  private describeStream(stream: ActivityStream, nowMs: number, firstFailureAtMs: number): Record<string, unknown> {
    const age = (atMs: number | null): number | null => (atMs === null ? null : nowMs - atMs)
    const { openedAtMs, lastEventAtMs } = stream
    const receiving = openedAtMs !== null && lastEventAtMs !== null
      && lastEventAtMs >= openedAtMs && lastEventAtMs > firstFailureAtMs
    return {
      kind: 'activity',
      // A browser can go on calling a dead connection open, and can fail the
      // requests just before it reports the stream lost. Opening proves little
      // either: it takes only the reply's headers. So 'receiving' needs an
      // event, pings included, on this connection since the first of these
      // failures. Without one it is 'unconfirmed', and only the ages are known.
      status: openedAtMs === null ? 'connecting' : receiving ? 'receiving' : 'unconfirmed',
      connectedAgeMs: age(openedAtMs),
      lastEventAgeMs: age(lastEventAtMs),
      lostAgeMs: age(stream.lostAtMs),
      failedAttempts: stream.failedAttempts,
    }
  }

  private pushOutcome(outcome: RecentApiOutcome): void {
    const cutoffMs = Date.now() - RECENT_OUTCOME_WINDOW_MS
    this.recentOutcomes.push(outcome)
    this.recentOutcomes = this.recentOutcomes
      .filter((item) => Date.parse(item.at) >= cutoffMs)
      .slice(-MAX_RECENT_OUTCOMES)
  }

  private maybeReportSuspectedStall(trigger: StallTrigger): void {
    if (typeof window === 'undefined') return

    const nowMs = Date.now()
    if (nowMs - this.lastStallIncidentAtMs < STALL_INCIDENT_COOLDOWN_MS) {
      return
    }

    const recent = this.recentOutcomes.filter((outcome) => nowMs - Date.parse(outcome.at) <= RECENT_OUTCOME_WINDOW_MS)
    const failingRecent = recent.filter(
      (outcome) => (outcome.status === 'timeout' || outcome.status === 'failed') && !outcome.suspectedTabSuspension,
    )
    const distinctFailingPaths = new Set(failingRecent.map((outcome) => `${outcome.method} ${outcome.path}`))
    const timeoutCount = failingRecent.filter((outcome) => outcome.status === 'timeout').length
    const pendingRequests = Array.from(this.pendingRequests.values())
    const oldestPendingAgeMs = pendingRequests.reduce((maxAge, request) => {
      const ageMs = nowMs - request.startedAtMs
      return ageMs > maxAge ? ageMs : maxAge
    }, 0)

    const shouldReport =
      (timeoutCount >= 2 && distinctFailingPaths.size >= 2)
      || (failingRecent.length >= 4 && distinctFailingPaths.size >= 3)
      || (pendingRequests.length >= 6 && oldestPendingAgeMs >= 10_000 && failingRecent.length >= 2)

    if (!shouldReport) {
      return
    }

    this.lastStallIncidentAtMs = nowMs

    const firstFailureAtMs = Math.min(...failingRecent.map((outcome) => Date.parse(outcome.at)))
    const streamHealth = this.stream ? [this.describeStream(this.stream, nowMs, firstFailureAtMs)] : []

    const pendingSummaries = pendingRequests
      .sort((a, b) => a.startedAtMs - b.startedAtMs)
      .slice(0, MAX_PENDING_REQUESTS_IN_INCIDENT)
      .map((request) => ({
        method: request.method,
        path: request.path,
        ageMs: nowMs - request.startedAtMs,
        timeoutMs: request.timeoutMs,
      }))

    sendBrowserIncident({
      type: 'suspected-tab-network-stall',
      severity: 'error',
      message: 'Burst of client request failures suggests browser-tab transport stall',
      details: {
        trigger,
        visibilityState: document.visibilityState,
        online: typeof navigator !== 'undefined' ? navigator.onLine : undefined,
        pendingRequestCount: pendingRequests.length,
        oldestPendingRequestAgeMs: oldestPendingAgeMs || 0,
        pendingRequests: pendingSummaries,
        recentApiOutcomes: recent.slice(-12),
        firstFailureAgeMs: nowMs - firstFailureAtMs,
        // How long ago the browser said the page was about to be reloaded or
        // left. A clue to why requests failed, not proof: leaving can be
        // cancelled, or can happen during a real stall.
        pageLeavingAgeMs: this.pageLeavingAtMs === null ? null : nowMs - this.pageLeavingAtMs,
        streamHealth,
      },
    })

    window.dispatchEvent(new CustomEvent(SUSPECTED_TAB_NETWORK_STALL_EVENT, {
      detail: {
        trigger,
        pendingRequestCount: pendingRequests.length,
        oldestPendingRequestAgeMs: oldestPendingAgeMs || 0,
        recentApiOutcomes: recent.slice(-12),
        streamHealth,
      },
    }))
  }
}

let instance: NetworkHealthMonitor | null = null

export function getNetworkHealthMonitor(): NetworkHealthMonitor {
  if (!instance) {
    instance = new NetworkHealthMonitor()
  }
  return instance
}
