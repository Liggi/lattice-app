/**
 * Where a conversation is, and which others are a tap away. The server gives
 * out the places: see `services/sessions/project-places.ts`.
 */
import { useMemo, useRef } from 'react';
import { keyOf, workersPlace, type Place } from '@/utils/project-places';
import type { WorkersResponse } from '@/types/worker-events';
import type { UnifiedConversationSummary } from '../../../types';
import { chosenFor } from './chosen';
import type { World } from './scene';

const heard = new Map<string, Place>();
/** Takes in what the server says of a conversation. A project's answer says where its workers are too, so that going to one of them comes straight to its place. */
export function hearPlaces(conversationId: string, { place, workers }: Pick<WorkersResponse, 'place' | 'workers'>): void {
  if (!place) return;
  heard.set(conversationId, place);
  if (!place.near) for (const { worker, station } of workers) if (station) heard.set(worker, workersPlace(place, station.look));
}

/** The place the server last gave, or what is known of it from elsewhere until it has. Undefined is not known yet, and null is none. */
export function usePlace(conversationId: string | undefined, answered: Place | null | undefined, listed: UnifiedConversationSummary | null): Place | null | undefined {
  const now = answered ?? (conversationId ? heard.get(conversationId) : undefined) ?? listed?.place ?? answered;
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
    const near = (id: string, place: Place | undefined): { world: World; place: Place }[] => { const world = chosenFor(id), at = heard.get(id) ?? place; return world && at ? [{ world, place: at }] : []; };
    const recent = [...conversations].sort((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '')).flatMap((it) => near(it.conversationId, it.place)).slice(0, RECENT);
    return [...near(conversationId, undefined), ...team.split(' ').flatMap((id) => near(id, undefined)), ...recent];
  }, [conversationId, team, conversations]);
}
