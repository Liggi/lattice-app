/**
 * History the reader asked for (scroll-up, or a jump to an old message) is
 * held past the 2,000-event cap while they read it, and let go once they
 * follow the live end again, so a busy chat left open stays bounded.
 */
import { describe, it, expect } from 'vitest'
import { MAX_CLIENT_EVENTS, sessionReducer, type SessionReducerState } from '../../src/client/use-session.js'
import type { SessionEvent } from '../../src/protocol/events.js'

function events(from: number, to: number): SessionEvent[] {
  const out: SessionEvent[] = []
  for (let seq = from; seq <= to; seq++) out.push({ seq, type: 'content', timestamp: seq, data: {} } as unknown as SessionEvent)
  return out
}

function tail(): SessionReducerState {
  // The newest MAX_CLIENT_EVENTS events of a 5,000-event conversation.
  return sessionReducer(
    { events: [], lastSeq: 0, connected: true, error: null, sessionId: 's1' },
    { type: 'RESET', events: events(3001, 5000), sessionId: 's1' },
  )
}

const live = (state: SessionReducerState, seq: number) => sessionReducer(state, { type: 'EVENT', event: events(seq, seq)[0] })

describe('requested history and the client event cap', () => {
  it('keeps requested older history through live events', () => {
    let state = sessionReducer(tail(), { type: 'PREPEND_HISTORY', events: events(10, 3000), requested: true })
    state = live(live(state, 5001), 5002)
    expect(state.events[0].seq).toBe(10)
    expect(state.events.at(-1)!.seq).toBe(5002)
  })

  it('applies the cap again once released, and on every live event after', () => {
    let state = sessionReducer(tail(), { type: 'PREPEND_HISTORY', events: events(10, 3000), requested: true })
    state = sessionReducer(state, { type: 'RELEASE_HISTORY' })
    expect(state.events).toHaveLength(MAX_CLIENT_EVENTS)
    expect(state.events.at(-1)!.seq).toBe(5000)
    state = live(state, 5001)
    expect(state.events).toHaveLength(MAX_CLIENT_EVENTS)
    expect(state.events[0].seq).toBe(3002)
  })

  it('does not hold history the client loaded on its own', () => {
    let state = sessionReducer(tail(), { type: 'PREPEND_HISTORY', events: events(10, 3000) })
    state = live(state, 5001)
    expect(state.events).toHaveLength(MAX_CLIENT_EVENTS)
  })

  it('keeps a reply whole when the cut lands in it, and lets it go once it is all past the cap', () => {
    const reply = (from: number, to: number) => events(from, to).map((e) => ({ ...e, runId: 'r1', data: { messageId: 'long' } }) as SessionEvent)
    let state: SessionReducerState = { events: [], lastSeq: 0, connected: true, lost: null, error: null, sessionId: 's1' }
    state = sessionReducer(state, { type: 'RESET', events: [...events(1, 500), ...reply(501, 3500)], sessionId: 's1' })
    state = live(state, 3501)
    expect(state.events[0].seq).toBe(501)
    expect(state.events.at(-1)!.seq).toBe(3501)
    for (let seq = 3502; seq <= 3500 + MAX_CLIENT_EVENTS; seq++) state = live(state, seq)
    expect(state.events[0].seq).toBe(3501)
    expect(state.events).toHaveLength(MAX_CLIENT_EVENTS)
  })
})
