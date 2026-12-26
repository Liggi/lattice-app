import { storage } from '../../../utils/storage';
import type { Picture } from '../../ConversationHeader/LookSwitch';
import type { World } from './scene';

/** The scenes there are to pick from. */
export const PICTURES: readonly Picture[] = ['harbour', 'moon'];
const keyOf = (conversationId: string): string => `lattice.scene.${conversationId}`;

/** What this device picked for a conversation, or null for the chat. */
export function chosenFor(conversationId: string | undefined): World | null {
  const stored = conversationId ? storage.get<unknown>(keyOf(conversationId), null) : null;
  return PICTURES.find((world) => world === stored) ?? null;
}
export function choose(conversationId: string, world: World | null): void {
  if (world) storage.set(keyOf(conversationId), world);
  else storage.remove(keyOf(conversationId));
}

/** The last picture shown on this device, for a conversation that has had none. */
const LAST = 'lattice.scene-last';
const lastKeyOf = (conversationId: string): string => `${LAST}.${conversationId}`;

/** Where the switch goes from the chat. Going to the chat takes away the choice above but not this. */
export function lastPicture(conversationId: string | undefined): Picture {
  const known: unknown[] = [chosenFor(conversationId), conversationId && storage.get<unknown>(lastKeyOf(conversationId), null), storage.get<unknown>(LAST, null)];
  return known.map((each) => PICTURES.find((picture) => picture === each)).find(Boolean) ?? 'harbour';
}
export function keepLast(conversationId: string, picture: Picture): void {
  storage.set(lastKeyOf(conversationId), picture);
  storage.set(LAST, picture);
}
