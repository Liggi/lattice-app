import { type JSX, useLayoutEffect, useRef, useState } from 'react';
import './nav-join.css';

interface Box { top: number; left: number; height: number }

/**
 * A named rail mounted while its last instance is still up, or within this
 * long of it going, is the same rail after a route change, so its join slides
 * on from where it was. Later than that it is a fresh visit and the join is
 * simply drawn in place.
 */
const REMOUNT_GRACE_MS = 1_000;

/** Where each named rail's join last sat, kept outside React because every route mounts its rail anew. */
const rails = new Map<string, { box: Box | null; mounts: number; unmountedAt: number }>();

function railMemory(name: string): { box: Box | null; mounts: number; unmountedAt: number } {
  let memory = rails.get(name);
  if (!memory) {
    memory = { box: null, mounts: 0, unmountedAt: 0 };
    rails.set(name, memory);
  }
  return memory;
}

const same = (a: Box | null, b: Box | null) =>
  a === b || (a !== null && b !== null && a.top === b.top && a.left === b.left && a.height === b.height);

// The hairline's quarter turn out of the row, and the pane's colour inside it. The corner's
// last pixel row lies on the join's own top border; the wedge runs one more pixel into the
// join so it covers that border past the turn at any pixel scale. At fractional scales the
// border snaps to device pixels and this drawing does not, so a wedge that stopped at the
// border's edge left a sliver of it running on past the curve.
const CORNER = 'M 10.5 0.5 A 10 10 0 0 1 0.5 10.5';
const WEDGE = 'M 11 0.5 L 10.5 0.5 A 10 10 0 0 1 0.5 10.5 L 0.5 12 L 11 12 Z';

/**
 * A nav rail's selected row joined to the pane beside it: one element laid
 * under the row inside `host`, running to the host's right edge, where it
 * breaks the rail's dividing hairline and rounds the two corners outward. It
 * is placed from the real row's box, so wrapped titles, folded groups and
 * rows leaving the list all move it, and it scrolls with the list natively.
 *
 * The host carries `nav-join-host` and the rail around it `nav-join-rail`
 * (nav-join.css). Desktop only: on a phone nothing is drawn.
 */
export function NavJoin({ host, selector, name }: {
  /** The positioned element the rows sit in; pass it from a state ref so the join is placed before the first paint. */
  host: HTMLElement | null;
  /** Matches the selected row inside the host. */
  selector: string;
  /** Names the rail across remounts, so the join slides between routes that each mount the rail anew. */
  name?: string;
}): JSX.Element | null {
  const [box, setBox] = useState<Box | null>(() => {
    if (!name) return null;
    const memory = railMemory(name);
    return memory.mounts > 0 || Date.now() - memory.unmountedAt < REMOUNT_GRACE_MS ? memory.box : null;
  });
  // Drawn without a transition until it has been placed once, so it never flies in from nowhere.
  const [settled, setSettled] = useState(box !== null);
  const carried = useRef(box !== null);

  useLayoutEffect(() => {
    if (!host) return;
    const memory = name ? railMemory(name) : null;
    if (memory) memory.mounts += 1;
    let frame = 0;
    const measure = () => {
      // Hidden along with its page (a route suspending on its way out): nothing to place, and nothing to forget.
      if (host.offsetParent === null) return;
      const row = host.querySelector<HTMLElement>(selector);
      if (!row || row.offsetParent === null) {
        if (memory) memory.box = null;
        setBox(null);
        setSettled(false);
        return;
      }
      const outer = host.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const next = {
        top: Math.round(r.top - outer.top + host.scrollTop - host.clientTop),
        left: Math.round(r.left - outer.left + host.scrollLeft - host.clientLeft),
        height: Math.round(r.height),
      };
      if (memory) memory.box = next;
      setBox((prev) => (same(prev, next) ? prev : next));
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    // Carried over from the last mount: let it paint where it was, then move it. One frame is
    // not enough, since a frame's callbacks run before the new element has been styled at all.
    if (carried.current) {
      carried.current = false;
      frame = requestAnimationFrame(schedule);
    } else measure();
    const resize = new ResizeObserver(schedule);
    resize.observe(host);
    for (const child of host.children) resize.observe(child);
    // Selection is an attribute change on a row; lists also gain and lose rows.
    const mutation = new MutationObserver(schedule);
    mutation.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'data-current', 'class'] });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      if (memory) {
        memory.mounts -= 1;
        memory.unmountedAt = Date.now();
      }
    };
  }, [host, selector, name]);

  useLayoutEffect(() => {
    if (!box || settled) return;
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(frame);
  }, [box, settled]);

  if (!box) return null;
  return (
    <div
      aria-hidden="true"
      className="nav-join"
      data-first={settled ? undefined : ''}
      style={{ top: box.top, left: box.left, height: box.height }}
    >
      {(['top', 'bottom'] as const).map((side) => (
        <svg key={side} className={`nav-join-corner nav-join-corner--${side}`} width={11} height={12} viewBox="0 0 11 12" fill="none">
          <path d={WEDGE} fill="var(--nav-join-pane)" />
          <path d={CORNER} stroke="var(--nav-join-ring)" strokeWidth={1} />
        </svg>
      ))}
    </div>
  );
}
