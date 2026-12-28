/** Where the server has said each conversation is, kept for the page: see `services/sessions/project-places.ts`. */
import { workersPlace, type Place } from '@/utils/project-places';
import type { WorkersResponse } from '@/types/worker-events';

const heard = new Map<string, Place>();
export const heardPlace = (conversationId: string): Place | undefined => heard.get(conversationId);
/** Takes in what the server says of a conversation. A project's answer says where its workers are too, so that going to one of them comes straight to its place. */
export function hearPlaces(conversationId: string, { place, workers }: Pick<WorkersResponse, 'place' | 'workers'>): void {
  if (!place) return;
  heard.set(conversationId, place);
  if (!place.near) for (const { worker, station } of workers) if (station) heard.set(worker, workersPlace(place, station.look, station.place));
}
