/**
 * Which view each project opens in, on this device. A project follows the
 * default until one is chosen for it, and its workers' conversations follow the
 * project until one is chosen for them. A view that isn't available just now
 * (pixel art turned off) is passed over and its choice kept.
 *
 * A choice is stored as the name of the view, or of the variant for a view that
 * has them. That is how Harbour and the Moon were stored for each conversation
 * before there were views, so those choices are still read as they are.
 */
import { useSyncExternalStore } from 'react';
import { pixelsOn, watchPixels } from '../utils/pixels';
import { storage } from '../utils/storage';
import { VIEW_IDS, viewOf, type ViewId } from './registry';

export interface ViewChoice { view: ViewId; variant: string }
export interface ResolvedView extends ViewChoice {
  /** Whose choice it is: this conversation's own, its project's, or the default. */
  from: 'own' | 'project' | 'default';
}

const DEFAULT = 'default';
const CLASSIC: ViewChoice = { view: 'classic', variant: '' };
const keyOf = (id: string): string => `lattice.scene.${id}`;
/** The variant it last had, for when it goes back to the view that has it. */
const variantKey = (id: string): string => `lattice.scene-last.${id}`;
const listeners = new Set<() => void>();

const variantsOf = (view: ViewId): string[] => Object.keys(viewOf(view).variants ?? {});
function read(key: string): ViewChoice | null {
  const stored = storage.get<unknown>(key, null);
  if (typeof stored !== 'string') return null;
  for (const view of VIEW_IDS) {
    const variants = variantsOf(view);
    if (stored === view) return { view, variant: variants[0] ?? '' };
    if (variants.includes(stored)) return { view, variant: stored };
  }
  return null;
}

export function isAvailable(view: ViewId): boolean {
  if (view === 'pixel-art') return pixelsOn();
  return true;
}

/** The view somebody picked for every conversation, and the variant they picked for `of` with it or without. Null for what nobody has picked, which `defaultView` fills in. */
function pickedDefault(of: ViewId): { view: ViewId | null; variant: string | null } {
  const stored = read(keyOf(DEFAULT));
  const variant = [read(keyOf(DEFAULT)), read(variantKey(DEFAULT))].find((each) => each?.view === of)?.variant;
  return { view: stored && isAvailable(stored.view) ? stored.view : null, variant: variant ?? null };
}
/** What a conversation follows until it has a choice of its own. */
export function defaultView(): ViewChoice {
  const stored = read(keyOf(DEFAULT));
  return stored && isAvailable(stored.view) ? stored : CLASSIC;
}

export function resolveView(id: string | undefined, parent: string | null): ResolvedView {
  const own = id ? read(keyOf(id)) : null;
  if (own && isAvailable(own.view)) return { ...own, from: 'own' };
  const project = parent ? read(keyOf(parent)) : null;
  if (project && isAvailable(project.view)) return { ...project, from: 'project' };
  return { ...defaultView(), from: 'default' };
}

/** The variant a view would open with here: the one last chosen here, for the project, or by default. */
export function variantFor(id: string, parent: string | null, view: ViewId): string {
  for (const each of [id, parent, DEFAULT]) {
    if (!each) continue;
    for (const key of [keyOf(each), variantKey(each)]) {
      const stored = read(key);
      if (stored?.view === view) return stored.variant;
    }
  }
  return variantsOf(view)[0] ?? '';
}

function store(id: string, choice: ViewChoice | null): void {
  const was = read(keyOf(id));
  if (was?.variant && was.view !== choice?.view) storage.set(variantKey(id), was.variant);
  if (choice) storage.set(keyOf(id), choice.variant || choice.view);
  else storage.remove(keyOf(id));
  for (const listener of listeners) listener();
}

/** For one conversation. Null has it follow its project or the default again. */
export const chooseView = (id: string, choice: ViewChoice | null): void => store(id, choice);

export function chooseDefault(choice: ViewChoice): void {
  store(DEFAULT, choice);
}
export const defaultVariant = (view: ViewId): string => variantFor(DEFAULT, null, view);
/** The variant that view opens with by default, whether or not it is the default view. */
export function chooseDefaultVariant(view: ViewId, variant: string): void {
  if (read(keyOf(DEFAULT))?.view === view) store(DEFAULT, { view, variant });
  else {
    storage.set(variantKey(DEFAULT), variant);
    for (const listener of listeners) listener();
  }
}

function watch(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  const stops = [watchPixels(listener)];
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
    for (const stop of stops) stop();
  };
}

/** Anything read from here, as it is now. It has to come to a string, to tell when it has changed. */
const useStored = (of: () => string): string => useSyncExternalStore(watch, of);

export function useResolvedView(id: string | undefined, parent: string | null): ResolvedView {
  const [view, variant, from] = useStored(() => { const it = resolveView(id, parent); return `${it.view} ${it.variant} ${it.from}`; }).split(' ');
  return { view: view as ViewId, variant, from: from as ResolvedView['from'] };
}
export function useDefaultView(): ViewChoice {
  const [view, variant] = useStored(() => { const it = defaultView(); return `${it.view} ${it.variant}`; }).split(' ');
  return { view: view as ViewId, variant };
}
export function usePickedDefault(of: ViewId): { view: ViewId | null; variant: string | null } {
  const [view, variant] = useStored(() => { const it = pickedDefault(of); return `${it.view ?? ''} ${it.variant ?? ''}`; }).split(' ');
  return { view: (view || null) as ViewId | null, variant: variant || null };
}
export const useDefaultVariant = (view: ViewId): string => useStored(() => defaultVariant(view));
export const useAvailableViews = (): ViewId[] => useStored(() => VIEW_IDS.filter(isAvailable).join(' ')).split(' ') as ViewId[];
