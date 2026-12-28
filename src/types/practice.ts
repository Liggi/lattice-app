/**
 * What the server writes in a conversation's own log about the person in it:
 * that they came back, what they were given to go by, what they opened or went
 * by, and what they learned. Ids only, never what an item says, so an item
 * that is forgotten isn't still readable here.
 */
import type { ItemKind, ItemState } from './character.js';

/** Somebody familiar took this new session. `because` is what they had kept that made them suit it, and is empty when it was only work they had done. */
export const CHARACTER_RETURNED_EVENT = 'character:returned';
export interface CharacterReturnedData { characterId: string; because: string[] }

/** What a prompt had in it, as it was then. Being offered something is not using it. */
export const CHARACTER_OFFERED_EVENT = 'character:offered';
export interface CharacterOfferedData {
  characterId: string;
  items: { id: string; updatedAt: number; state: ItemState }[];
  /** Taken out of what they go by since it was last offered. */
  withdrawn?: string[];
}

/**
 * They really went to it. `opened` is that the material was read, and `outcome`
 * how it compared with the last time. `applied` is their own word that the work
 * went by it.
 */
export const CHARACTER_CONSULTED_EVENT = 'character:consulted';
export interface CharacterConsultedData {
  characterId: string;
  itemId: string;
  kind: ItemKind;
  use: 'opened' | 'applied';
  outcome: ItemState;
}

export const CHARACTER_LEARNED_EVENT = 'character:learned';
export interface CharacterLearnedData {
  characterId: string;
  itemId: string;
  kind: ItemKind;
  how: 'new' | 'again' | 'retired';
}
