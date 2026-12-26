import { useEffect, useRef, useSyncExternalStore } from 'react';
import { storage } from '../../../utils/storage';

/** How far into a project this device has shown, as the time of the newest thing on screen. */
const seenKey = (conversationId: string): string => `lattice.since.seen.${conversationId}`;
export const readSeen = (conversationId: string): number => storage.get<number>(seenKey(conversationId), 0);
const listeners = new Set<() => void>();
const listen = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function markSeen(conversationId: string, at: number): void {
  if (at <= readSeen(conversationId)) return;
  storage.set(seenKey(conversationId), at);
  for (const listener of listeners) listener();
}
export function useSeen(conversationId: string): number {
  return useSyncExternalStore(listen, () => readSeen(conversationId));
}

/**
 * The time of the newest reply read to its end on this device, in the talk box, Chat or All messages.
 * One line of it in Since your message isn't the reply. 0 before any has been.
 */
const heardKey = (conversationId: string): string => `lattice.since.heard.${conversationId}`;
export const readHeard = (conversationId: string): number => storage.get<number>(heardKey(conversationId), 0);
export function markHeard(conversationId: string, at: number): void {
  if (at <= readHeard(conversationId)) return;
  storage.set(heardKey(conversationId), at);
  for (const listener of listeners) listener();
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
