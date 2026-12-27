import { useEffect, useRef, useSyncExternalStore } from 'react';
import { storage } from '../utils/storage';

/**
 * What of a project this device has shown: everything up to a time, and past
 * that, line by line. The newest lines are at the top of the list, so reading
 * them says nothing about the older ones below.
 */
export interface Seen {
  upTo: number;
  /** The time of each line seen past `upTo`, by its key (`lineKey` in history.ts). */
  lines: Readonly<Record<string, number>>;
}
const seenKey = (conversationId: string): string => `lattice.since.seen.${conversationId}`;
const linesKey = (conversationId: string): string => `lattice.since.lines.${conversationId}`;
const last = new Map<string, { raw: string; seen: Seen }>();
export function readSeen(conversationId: string): Seen {
  const upTo = storage.get<number>(seenKey(conversationId), 0), lines = storage.get<Record<string, number>>(linesKey(conversationId), {});
  // The same object for as long as it says the same.
  const raw = JSON.stringify([upTo, lines]), kept = last.get(conversationId);
  if (kept?.raw === raw) return kept.seen;
  const seen = { upTo, lines };
  last.set(conversationId, { raw, seen });
  return seen;
}
const listeners = new Set<() => void>();
const listen = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const tell = (): void => { for (const listener of listeners) listener(); };
/** Everything up to a time has been shown, which leaves nothing to keep about the lines before it. */
export function markSeen(conversationId: string, at: number): void {
  const { upTo, lines } = readSeen(conversationId);
  if (at <= upTo) return;
  storage.set(seenKey(conversationId), at);
  storage.set(linesKey(conversationId), Object.fromEntries(Object.entries(lines).filter(([, when]) => when > at)));
  tell();
}
/** These lines have been shown, by their keys and times. Nothing is said about any other. */
export function markLinesSeen(conversationId: string, shown: Readonly<Record<string, number>>): void {
  const { upTo, lines } = readSeen(conversationId);
  const added = Object.entries(shown).filter(([key, at]) => at > upTo && !(key in lines));
  if (added.length === 0) return;
  storage.set(linesKey(conversationId), { ...lines, ...Object.fromEntries(added) });
  tell();
}
export function useSeen(conversationId: string): Seen {
  return useSyncExternalStore(listen, () => readSeen(conversationId));
}

/**
 * The time of the newest reply read to its end on this device, in the talk box, Chat or All messages.
 * One line of it in Since your message isn't the reply. 0 before any has been.
 */
const heardKey = (conversationId: string): string => `lattice.since.heard.${conversationId}`;
export const readHeard = (conversationId: string): number => storage.get<number>(heardKey(conversationId), 0);
/** The key of a reply read to its end. Its time is all that whoever showed it knows it by. */
export const replyKey = (at: number): string => `reply-${at}`;
export function markHeard(conversationId: string, at: number): void {
  if (at <= 0) return;
  markLinesSeen(conversationId, { [replyKey(at)]: at });
  if (at <= readHeard(conversationId)) return;
  storage.set(heardKey(conversationId), at);
  tell();
}
export function useHeard(conversationId: string): number {
  return useSyncExternalStore(listen, () => readHeard(conversationId));
}

/** Marks what has been said as read while it is on screen, `on` being whether its end is. */
export function useHearing(conversationId: string | undefined, on: boolean, said: number): void {
  useEffect(() => {
    if (!on || !conversationId || !said) return;
    const hear = (): void => { if (!document.hidden) markHeard(conversationId, said); };
    hear();
    document.addEventListener('visibilitychange', hear);
    return () => document.removeEventListener('visibilitychange', hear);
  }, [conversationId, on, said]);
}

/** Whatever arrived while the chat was on screen has been seen, so it isn't news when a scene is next opened. */
export function useSeenInChat(conversationId: string | undefined, on: boolean, newest: number | undefined): void {
  const at = useRef(newest);
  at.current = newest;
  useEffect(() => {
    if (!on || !conversationId) return;
    const save = (): void => { if (at.current) markSeen(conversationId, at.current); };
    const hiding = (): void => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', hiding);
    window.addEventListener('pagehide', save);
    return () => {
      document.removeEventListener('visibilitychange', hiding);
      window.removeEventListener('pagehide', save);
      if (!document.hidden) save();
    };
  }, [conversationId, on]);
}
