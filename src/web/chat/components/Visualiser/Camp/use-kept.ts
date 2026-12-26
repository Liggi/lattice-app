/**
 * What whoever the conversation is with keeps in the picture, and when it is
 * seen being brought there. A project's beginning is played the first time
 * this device shows it, and something earned only while somebody watches.
 * Opened again, everything is simply in its place.
 */
import { useRef } from 'react';
import type { Character } from '@/types/character';
import type { Place } from '@/utils/project-places';
import { storage } from '../../../utils/storage';
import type { Bringing } from '../Together/company';

const keyOf = (conversationId: string): string => `lattice.began.${conversationId}`;
/** A project older than this has begun already, wherever it was seen: without it, every other device would act out an old one as if it were new. */
const NEW_MS = 24 * 60 * 60_000;

interface Kept { keeps?: Bringing['what']; brings?: Bringing }

/** `known` is whether the server has said who works here, and `alone` whether this is a camp. `watched` is false until the picture has been seen as things stood before. */
export function useKept(character: Character | null | undefined, { known, place, workers, watched }: { known: boolean; place?: Place; workers: number; watched: boolean }): Kept & { seen: () => void } {
  const before = useRef<{ role: Character['role']; keepsake: boolean } | null>(null);
  const brings = useRef<Bringing | undefined>(undefined);
  const alone = place?.near?.alone === true;
  // What it says of who this is and where they are comes in one answer.
  if (!character || !known || !place || (character.role === 'solo' && place.near && !alone)) return { seen: () => {} };
  const { conversationId, role, promotedAt, startedAt, keepsake } = character;
  const what = keepsake ? 'carving' : 'light', was = before.current;
  if (!was || was.role !== role) {
    const at = promotedAt ?? startedAt, id = `${conversationId} ${at}`, live = was?.role === 'solo' && watched;
    if (role === 'coordinator' && (live || (workers === 0 && Date.now() - at < NEW_MS)) && storage.get<number | null>(keyOf(conversationId), null) !== at) {
      brings.current = { id, how: promotedAt === null ? 'founded' : 'camp', what };
    }
  } else if (keepsake && !was.keepsake && watched) brings.current = { id: `${conversationId} ${keepsake.messageId}`, how: 'earned', what };
  before.current = { role, keepsake: keepsake !== null };
  return {
    // A lantern is for the first of them to find the table by.
    keeps: keepsake ? 'carving' : role === 'coordinator' && workers === 0 ? 'light' : undefined,
    brings: brings.current,
    seen: () => { if (brings.current && brings.current.how !== 'earned') storage.set(keyOf(conversationId), promotedAt ?? startedAt); },
  };
}
