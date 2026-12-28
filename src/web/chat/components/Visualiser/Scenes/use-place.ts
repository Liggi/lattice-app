/**
 * Where a conversation is, and which others are a tap away. The server gives
 * out the places: see `services/sessions/project-places.ts`.
 */
import { useMemo, useRef } from 'react';
import { keyOf, type Place } from '@/utils/project-places';
import type { UnifiedConversationSummary } from '../../../types';
import { heardPlace } from '../../../project/places';
import { resolveView } from '../../../views/choice';
import { isPack } from '../Packs/pack';
import type { World } from './scene';

/** The place the server last gave, or what is known of it from elsewhere until it has. Undefined is not known yet, and null is none. */
export function usePlace(conversationId: string | undefined, answered: Place | null | undefined, listed: UnifiedConversationSummary | null): Place | null | undefined {
  const now = answered ?? (conversationId ? heardPlace(conversationId) : undefined) ?? listed?.place ?? answered;
  const held = useRef(now);
  // Every answer brings a new copy of the same thing.
  if (!now || !held.current || keyOf(now) !== keyOf(held.current)) held.current = now;
  return held.current;
}

/** As many projects as were written to on the busiest of the 28 days up to 24 December 2026. A picture of each is 2.2 MB on a desktop. */
const RECENT = 12;
/** What somebody may go to next that opens on a scene here: this conversation's workers, and the conversations used last. */
export function usePlacesNear(conversationId: string, workers: readonly { worker: string }[], conversations: readonly UnifiedConversationSummary[]): { world: World; place: Place }[] {
  const team = workers.map(({ worker }) => worker).join(' ');
  return useMemo(() => {
    const near = (id: string, parent: string | null, place: Place | undefined): { world: World; place: Place }[] => {
      const { view, variant } = resolveView(id, parent), at = heardPlace(id) ?? place;
      return view === 'pixel-art' && at && !isPack(variant as World) ? [{ world: variant as World, place: at }] : [];
    };
    const recent = [...conversations].sort((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '')).flatMap((it) => near(it.conversationId, it.pickedUpFrom ?? null, it.place)).slice(0, RECENT);
    return [...near(conversationId, null, undefined), ...team.split(' ').flatMap((id) => near(id, conversationId, undefined)), ...recent];
  }, [conversationId, team, conversations]);
}
