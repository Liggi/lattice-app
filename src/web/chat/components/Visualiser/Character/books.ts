/**
 * The last that was read of each person, so that a sheet opened again, or
 * from the page of somebody they worked with, has it at once. It is asked for
 * again every time and is only what is up until the answer comes.
 */
import type { CharacterBook } from '@/types/character';
import { api } from '../../../services/api';

/** As many as a project of the largest kind has out at once. */
const KEPT = 40;
const books = new Map<string, CharacterBook>();
const key = (characterId: string, from: string): string => `${characterId} ${from}`;

export const lastBook = (characterId: string, from: string): CharacterBook | null => books.get(key(characterId, from)) ?? null;
export function keepBook(from: string, book: CharacterBook): void {
  const at = key(book.characterId, from);
  books.delete(at);
  books.set(at, book);
  if (books.size > KEPT) books.delete(books.keys().next().value!);
}
export async function readBook(characterId: string, from: string): Promise<CharacterBook> {
  const { book } = await api.getCharacterBook(characterId, from);
  keepBook(from, book);
  return book;
}
