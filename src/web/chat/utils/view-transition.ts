import { flushSync } from 'react-dom';

type StartViewTransition = (options: { update: () => void | Promise<void>; types: string[] }) => { finished: Promise<void> };

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Whether this browser can run a typed view transition, which is what keeps the rest of the page out of it. */
export function canViewTransition(): boolean {
  if (typeof document === 'undefined' || !('startViewTransition' in document)) return false;
  if (typeof CSS === 'undefined' || !CSS.supports('selector(:active-view-transition-type(a))')) return false;
  return !prefersReducedMotion() && document.visibilityState === 'visible';
}

/**
 * Runs `update` as a view transition of the given type, or at once where the
 * browser has none or the reader asked for reduced motion.
 *
 * The update is committed synchronously inside the browser's callback. React's
 * own `<ViewTransition>` needs the update to be a React Transition, and the
 * router runs with those off (`useTransitions={false}` in App.tsx, whose
 * comment records multi-second navigation delays with them on), so the
 * transition is started here and React is flushed inside it. List data from
 * react-query arrives outside a Transition too.
 *
 * `settle`, when given, runs after the update and before the new state is
 * captured: the place to wait briefly for content, or to mark where a
 * travelling part lands. The old view stays on screen until it resolves.
 */
export function runViewTransition(
  type: string,
  update: () => void,
  settle?: () => void | Promise<void>,
): Promise<void> {
  if (!canViewTransition()) {
    update();
    return Promise.resolve();
  }
  let ran = false;
  const run = async (): Promise<void> => {
    ran = true;
    flushSync(update);
    await settle?.();
  };
  try {
    const transition = (document.startViewTransition as unknown as StartViewTransition).call(document, { update: run, types: [type] });
    // A skipped transition (the tab was hidden, another one started) still ran the update.
    return transition.finished.catch(() => undefined);
  } catch {
    if (!ran) update();
    return Promise.resolve();
  }
}
