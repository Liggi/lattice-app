/**
 * What an annotation records about the spot the user picked, read from the
 * page: the screen's name, the React components around the element, a CSS
 * selector, its text, and which session the screen showed.
 */

import type { AnnotationContext, AnnotationRect } from '@/types/annotations';

/** Marks the annotate overlay, so picking, hit-testing and the screenshot all skip it. */
export const OVERLAY_ATTR = 'data-annotation-overlay';

const PHONE_MAX_WIDTH = 767;

/** The screen in words, from the route and the Inbox tab. */
export function screenName(pathname: string, search: string): string {
  const tab = new URLSearchParams(search).get('tab');
  if (pathname === '/inbox') return tab ? `Inbox / ${tab.charAt(0).toUpperCase()}${tab.slice(1)}` : 'Inbox / Work';
  if (pathname === '/running' || pathname === '/lab/running') return 'Jobs';
  if (pathname.startsWith('/c/')) return 'Chat';
  if (pathname.startsWith('/settings')) return `Settings${pathname.split('/')[2] ? ` / ${pathname.split('/')[2]}` : ''}`;
  if (pathname === '/new') return 'New session';
  if (pathname.startsWith('/p/')) return `Plugin / ${pathname.split('/')[2] ?? ''}`;
  if (pathname.startsWith('/map')) return 'Map';
  return pathname || '/';
}

export function conversationIdFromPath(pathname: string): string | null {
  const match = /^\/c\/(conv-[\w-]+)/.exec(pathname);
  return match ? match[1] : null;
}

interface Fiber {
  type: unknown;
  return: Fiber | null;
}

/** Minified production names are a letter or two; real component names are longer words. */
function readableName(type: unknown): string | null {
  if (!type || (typeof type !== 'function' && typeof type !== 'object')) return null;
  const named = type as { displayName?: string; name?: string; render?: { displayName?: string; name?: string }; type?: unknown };
  const name = named.displayName ?? named.name ?? named.render?.displayName ?? named.render?.name ?? null;
  if (!name || !/^[A-Z][A-Za-z0-9]{3,}$/.test(name) || !/[a-z]/.test(name)) return null;
  return name;
}

function fiberOf(el: Element): Fiber | null {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  return key ? (el as unknown as Record<string, Fiber>)[key] : null;
}

/** Context plumbing and Radix/router wrappers say nothing about where in Lattice's source the element lives. */
const LIBRARY_WRAPPER = /(Context|Provider|Consumer|Bridge)$|^(Fragment|Suspense|StrictMode|Location|Navigation|BrowserRouter|Route|Routes|RenderedRoute|Router|Slot|SlotClone|Primitive|Presence|Portal|DismissableLayer|FocusScope|Popper|Popover|Tooltip|Collection|Menu|Dialog|ErrorBoundary|Contained)/;

/** React components from the element outwards, nearest first, without repeats or library wrappers. */
export function componentStack(el: Element, limit = 12): string[] {
  const names: string[] = [];
  let fiber = fiberOf(el);
  while (fiber && names.length < limit) {
    const name = readableName(fiber.type);
    if (name && names.at(-1) !== name && !LIBRARY_WRAPPER.test(name)) names.push(name);
    fiber = fiber.return;
  }
  return names;
}

/** The nearest `data-testid`s around the element, which hold up when component names are minified. */
function testIdTrail(el: Element): string[] {
  const ids: string[] = [];
  for (let node: Element | null = el; node && ids.length < 4; node = node.parentElement) {
    const id = node.getAttribute('data-testid');
    if (id) ids.push(id);
  }
  return ids;
}

/** A selector that names the element through its nearest test id or id, short enough to read. */
export function selectorFor(el: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = el; node && node !== document.body && parts.length < 6; node = node.parentElement) {
    const testId = node.getAttribute('data-testid');
    if (testId) { parts.unshift(`[data-testid="${testId}"]`); break; }
    if (node.id) { parts.unshift(`#${CSS.escape(node.id)}`); break; }
    const parent: Element | null = node.parentElement;
    let part = node.tagName.toLowerCase();
    if (parent) {
      const same = Array.from(parent.children).filter((child) => child.tagName === node!.tagName);
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
    }
    parts.unshift(part);
  }
  return parts.join(' > ');
}

/** The hint shown beside the hover frame: the nearest component's name, else the element's tag. */
export function elementHint(el: Element): string {
  return componentStack(el, 1)[0] ?? testIdTrail(el)[0] ?? el.tagName.toLowerCase();
}

export function rectOf(el: Element): AnnotationRect {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
}

/** The topmost page element under a point, looking past the overlay. */
export function elementAt(x: number, y: number): Element | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.closest(`[${OVERLAY_ATTR}]`)) continue;
    if (el === document.documentElement || el === document.body) return null;
    return el;
  }
  return null;
}

/** The elements a dragged region covers most of, for its component and selector cues. */
function regionAnchor(rect: AnnotationRect): Element | null {
  const centre = elementAt(rect.x + rect.width / 2, rect.y + rect.height / 2);
  let node: Element | null = centre;
  // Climb until the element holds the whole region, so the cue names the container, not one word in it.
  while (node && node.parentElement && node !== document.body) {
    const r = node.getBoundingClientRect();
    if (r.left <= rect.x + 2 && r.top <= rect.y + 2 && r.right >= rect.x + rect.width - 2 && r.bottom >= rect.y + rect.height - 2) break;
    node = node.parentElement;
  }
  return node && node !== document.body ? node : centre;
}

export function readContext(input: { el: Element | null; rect: AnnotationRect; mode: 'element' | 'region' }): AnnotationContext {
  const { pathname, search, hash } = window.location;
  const el = input.mode === 'region' ? regionAnchor(input.rect) : input.el;
  const components = el ? componentStack(el) : [];
  const testIds = el ? testIdTrail(el) : [];
  const text = el ? (el as HTMLElement).innerText?.replace(/\s+/g, ' ').trim().slice(0, 300) ?? null : null;
  return {
    url: `${pathname}${search}${hash}`,
    screen: screenName(pathname, search),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    device: window.innerWidth <= PHONE_MAX_WIDTH ? 'phone' : 'desktop',
    mode: input.mode,
    components: components.length ? components : testIds,
    selector: el ? selectorFor(el) : null,
    rect: input.rect,
    text: text || null,
    conversationId: conversationIdFromPath(pathname),
  };
}
