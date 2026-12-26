import { useCallback, useEffect, useState } from 'react';
import { usePixels } from '../../../utils/pixels';
import { useToast } from '../../Toast/Toast';
import type { Place } from '@/utils/project-places';
import { choose, chosenFor } from './chosen';
import { warm } from './painter';
import type { World } from './scene';
import type SceneView from './SceneView';

type View = typeof SceneView;
/** Kept once fetched, so the next conversation that opens on a scene opens straight on it. */
let fetched: View | null = null;

export interface Scene {
  /** What this device picked for this conversation, or null for the chat. */
  chosen: World | null;
  /** What the switch says: the choice as soon as it is made, or null while something is being read in the chat. */
  wanted: World | null;
  /** What it shows now: the chat while something is being read there, or until the scene can be drawn. */
  showing: World | null;
  View: View | null;
  onChoose: (world: World | null) => void;
  /** Someone is about to choose: gets ready, so that the switch itself is quick. */
  onNear: (world: World) => void;
  /** Shows the chat until a scene is picked again or the conversation is left. */
  showText: () => void;
  fail: (error: unknown) => void;
}

/**
 * Whether this conversation is showing as the harbour or the Moon. Each
 * conversation has its own choice on each device, and opens on the chat until
 * it has one. Following something to a message shows the chat meanwhile.
 */
export function useScene(conversationId: string | undefined, jumpToMessageId: string | null, place: Place | null | undefined): Scene {
  const { showToast } = useToast();
  const [picked, setPicked] = useState(() => chosenFor(conversationId));
  // With pixel art off nothing is chosen, and nothing is fetched. The choice is kept for when it is on again.
  const chosen = usePixels() ? picked : null;
  const [reading, setReading] = useState(false);
  // Held here rather than by React's lazy, which would hold back the first switch for 300ms.
  const [View, setView] = useState<View | null>(() => fetched);
  const load = useCallback(() => import('./SceneView').then(({ default: view }) => { fetched = view; setView(() => view); }), []);
  const showText = useCallback(() => setReading(true), []);
  useEffect(() => { if (jumpToMessageId) setReading(true); }, [jumpToMessageId]);

  const fail = useCallback((error: unknown) => {
    console.error('[Scene] stopped:', error);
    setReading(true);
    showToast({ title: 'The picture stopped, so here is the chat', type: 'error' });
  }, [showToast]);
  const onNear = useCallback((world: World) => {
    // If it can't be fetched now, choosing it tries again and says so.
    load().catch(() => {});
    if (place !== undefined) warm({ world, phone: window.innerWidth < 640, place: place ?? undefined });
  }, [load, place]);
  const onChoose = useCallback((world: World | null) => {
    setReading(false);
    setPicked(world);
    if (conversationId) choose(conversationId, world);
  }, [conversationId]);
  useEffect(() => { if (chosen) load().catch(fail); }, [chosen, load, fail]);

  const wanted = reading ? null : chosen;
  return { chosen, wanted, showing: View ? wanted : null, View, onChoose, onNear, showText, fail };
}
