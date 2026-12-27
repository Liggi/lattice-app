/** The view a conversation is in, and going between it and the transcript under it. */
import { useCallback, useEffect, useState } from 'react';
import type { ProjectModel } from '../project/model';
import { useToast } from '../components/Toast/Toast';
import { chooseView, resolveView, useAvailableViews, useResolvedView, variantFor, type ResolvedView, type ViewChoice } from './choice';
import { shownAs, viewOf, type ProjectViewModule, type ViewId } from './registry';

/** Kept once fetched, so the next conversation that opens in a view opens straight in it. */
const fetched = new Map<ViewId, ProjectViewModule>();
const fetching = new Map<ViewId, Promise<ProjectViewModule>>();
/** Asked for once, however many want it. Only the first `import()` of it waits for its stylesheet, and without that it has no size to be laid out in. */
export function fetchView(view: ViewId, load: () => Promise<ProjectViewModule>): Promise<ProjectViewModule> {
  let coming = fetching.get(view);
  if (!coming) {
    coming = load().then((module) => { fetched.set(view, module); return module; })
      .catch((error: unknown) => { fetching.delete(view); throw error; });
    fetching.set(view, coming);
  }
  return coming;
}

/** What the header needs to offer the views, and the transcript under them. */
export interface ViewControl extends ResolvedView {
  /** The transcript is up in place of the view. Never so in Classic, whose view it is. */
  reading: boolean;
  available: readonly ViewId[];
  /** What it goes back to with no choice of its own. */
  otherwise: ResolvedView;
  /** What each view would open with here. */
  variantOf: (view: ViewId) => string;
  choose: (choice: ViewChoice | null) => void;
  /** Someone is about to choose it, so that the change itself is quick. */
  near: (choice: ViewChoice) => void;
  onTranscript: () => void;
  onView: () => void;
}
export interface ActiveView {
  control: ViewControl;
  /** The view itself, to be mounted for as long as it is the one chosen. Null in Classic, and until it has been fetched. */
  module: ProjectViewModule | null;
  /** Whether it is over the transcript now. */
  over: boolean;
  /** Its files are on their way, so the transcript shows for a moment and nobody has read it. */
  arriving: boolean;
  fail: (error: unknown) => void;
  /** Goes up each time it fails, for it to be started afresh when it is gone back to. */
  attempt: number;
}

/**
 * `followedTo` is a message somebody is being taken to, which is in the
 * transcript, and `openTranscript` is for opening there. Neither changes what was chosen.
 */
export function useProjectView({ conversationId, parent, followedTo, openTranscript, latest }: {
  conversationId: string | undefined;
  parent: string | null;
  followedTo: string | null;
  openTranscript: boolean;
  /** The project as it was last drawn, for a view to get ready for. */
  latest: { readonly current: ProjectModel | null };
}): ActiveView {
  const { showToast } = useToast();
  const resolved = useResolvedView(conversationId, parent), { view, variant } = resolved;
  const available = useAvailableViews();
  const [reading, setReading] = useState(openTranscript);
  // Held here rather than by React's lazy, which would hold back the first switch for 300ms.
  const [, arrived] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const { load } = viewOf(view), module = fetched.get(view) ?? null;

  useEffect(() => { if (followedTo) setReading(true); }, [followedTo]);
  const fail = useCallback((error: unknown) => {
    console.error(`[View] ${view} stopped:`, error);
    setReading(true);
    setAttempt((n) => n + 1);
    showToast({ title: `${shownAs(view, variant).name} stopped, so here is the transcript`, type: 'error' });
  }, [view, variant, showToast]);
  useEffect(() => {
    if (!load || fetched.has(view)) return;
    let here = true;
    fetchView(view, load).then(() => { if (here) arrived((n) => n + 1); }).catch((error: unknown) => { if (here) fail(error); });
    return () => { here = false; };
  }, [view, load, fail]);

  const classic = !load;
  return {
    control: {
      ...resolved, available, reading: reading && !classic,
      otherwise: resolveView(undefined, parent),
      variantOf: (each) => (conversationId ? variantFor(conversationId, parent, each) : ''),
      choose: (choice) => {
        setReading(false);
        if (conversationId) chooseView(conversationId, choice);
      },
      near: (choice) => {
        const next = viewOf(choice.view);
        if (!next.load) return;
        // If it can't be fetched now, choosing it tries again and says so.
        fetchView(choice.view, next.load).then(({ prepare }) => { if (latest.current) prepare?.(choice.variant, latest.current); }).catch(() => {});
      },
      onTranscript: () => setReading(true),
      onView: () => setReading(false),
    },
    module, over: module !== null && !reading, arriving: !classic && module === null, fail, attempt,
  };
}
