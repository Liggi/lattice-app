/**
 * How a session origin reaches the New screen: in the router location's
 * state, which the browser keeps in `history.state`, so it survives a reload
 * and StrictMode's double render without a second store that could re-attach
 * a stale origin to a later, unrelated New screen.
 */
import type { SessionOrigin } from '@/types/session-origin';

export interface SessionOriginLocationState {
  sessionOrigin: SessionOrigin;
}

export function sessionOriginState(origin: SessionOrigin): SessionOriginLocationState {
  return {
    sessionOrigin: {
      source: origin.source,
      label: origin.label,
      context: origin.context,
      ...(origin.href ? { href: origin.href } : {}),
      ...(origin.title ? { title: origin.title } : {}),
    },
  };
}

/** The origin a location carries, or null. */
export function sessionOriginFrom(state: unknown): SessionOrigin | null {
  const origin = (state as Partial<SessionOriginLocationState> | null)?.sessionOrigin;
  if (!origin || typeof origin !== 'object') return null;
  const { source, label, context } = origin;
  return typeof source === 'string' && typeof label === 'string' && typeof context === 'string' ? origin : null;
}
