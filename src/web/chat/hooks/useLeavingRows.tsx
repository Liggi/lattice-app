/**
 * Rows that leave a list instead of vanishing. A row whose item has gone from
 * the list stays for the length of its exit, fading while its height closes,
 * so the rows under it slide up into its place (`.motion-row` in
 * `styles/motion.css`).
 *
 * Only a row going is animated. Rows arriving, reordering or changing are
 * drawn as they come, so a list fed by a stream or a poll does not move on its
 * own account.
 *
 * A list can be given a name, which keeps what is leaving outside React. The
 * sidebar needs that: it is mounted again on every route change and archiving
 * a session navigates, so the new sidebar picks the exit up where the old one
 * was. An unnamed list keeps it with the component.
 */

import { type CSSProperties, type JSX, type ReactNode, useEffect, useMemo, useReducer, useRef } from 'react';

/** How long a leaving row stays; `motion-row-close` in styles/motion.css runs for the same time. */
export const ROW_LEAVE_MS = 340;

/** A list mounted again within this long of being unmounted carries on; later, it starts fresh. */
const REMOUNT_GRACE_MS = 1_000;

interface Leaving<T> {
  item: T;
  index: number;
  since: number;
}

interface ListMemory<T> {
  source: readonly T[] | null;
  ids: string[];
  byId: Map<string, T>;
  leaving: Map<string, Leaving<T>>;
  mounts: number;
  unmountedAt: number;
}

const memories = new Map<string, ListMemory<unknown>>();

export interface ShownRow<T> {
  id: string;
  item: T;
  /** When the row started leaving, or null while its item is in the list. */
  leavingSince: number | null;
}

function newMemory<T>(): ListMemory<T> {
  return { source: null, ids: [], byId: new Map(), leaving: new Map(), mounts: 0, unmountedAt: 0 };
}

function namedMemory<T>(name: string): ListMemory<T> {
  let memory = memories.get(name) as ListMemory<T> | undefined;
  if (!memory) {
    memory = newMemory<T>();
    memories.set(name, memory as ListMemory<unknown>);
  }
  return memory;
}

function remember<T>(memory: ListMemory<T>, named: boolean, items: readonly T[], idOf: (item: T) => string, enabled: boolean, now: number): void {
  const stale = named && memory.mounts === 0 && now - memory.unmountedAt > REMOUNT_GRACE_MS;
  if (stale || !enabled) {
    memory.source = null;
    memory.leaving.clear();
  }
  if (memory.source !== items) {
    const ids = items.map(idOf);
    const present = new Set(ids);
    if (memory.source !== null && enabled) {
      memory.ids.forEach((id, index) => {
        const item = memory.byId.get(id);
        if (!present.has(id) && !memory.leaving.has(id) && item !== undefined) memory.leaving.set(id, { item, index, since: now });
      });
    }
    for (const id of ids) memory.leaving.delete(id);
    memory.source = items;
    memory.ids = ids;
    memory.byId = new Map(items.map((item, index) => [ids[index], item]));
  }
  for (const [id, row] of memory.leaving) if (now - row.since >= ROW_LEAVE_MS) memory.leaving.delete(id);
}

/**
 * `items` with the rows that have just left put back where they were, marked
 * as leaving. `name`, when given, identifies the list across remounts. Pass
 * `enabled: false` while the list is not yet loaded, so its emptying and
 * refilling is not read as every row leaving.
 */
export function useLeavingRows<T>(name: string | null, items: readonly T[], idOf: (item: T) => string, enabled = true): Array<ShownRow<T>> {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const own = useRef<ListMemory<T> | null>(null);
  own.current ??= newMemory<T>();
  const memory = name === null ? own.current : namedMemory<T>(name);
  remember(memory, name !== null, items, idOf, enabled, Date.now());

  useEffect(() => {
    memory.mounts += 1;
    return () => {
      memory.mounts -= 1;
      memory.unmountedAt = Date.now();
    };
  }, [memory]);

  // Draw again when the next exit ends, to drop its row.
  let nextEnd = Infinity;
  for (const row of memory.leaving.values()) nextEnd = Math.min(nextEnd, row.since + ROW_LEAVE_MS);
  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    const timer = setTimeout(redraw, Math.max(0, nextEnd - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [nextEnd]);

  const rows: Array<ShownRow<T>> = items.map((item, index) => ({ id: memory.ids[index], item, leavingSince: null }));
  const leaving = [...memory.leaving.entries()].sort((a, b) => a[1].index - b[1].index);
  for (const [id, row] of leaving) rows.splice(Math.min(row.index, rows.length), 0, { id, item: row.item, leavingSince: row.since });
  return rows;
}

/**
 * One row of a list drawn with `useLeavingRows`. `gap` is the space or divider
 * the list puts between rows, in pixels, which closes along with a leaving row.
 */
export function LeavingRow({ leavingSince, gap = 0, className = '', children }: {
  leavingSince: number | null;
  gap?: number;
  className?: string;
  children: ReactNode;
}): JSX.Element {
  const style = useMemo((): CSSProperties | undefined => {
    if (leavingSince === null) return undefined;
    return { '--motion-row-gap': `${gap}px`, '--motion-row-elapsed': `${Math.max(0, Date.now() - leavingSince)}ms` } as CSSProperties;
  }, [leavingSince, gap]);
  return (
    <div
      className={`motion-row ${className}`}
      data-leaving={leavingSince !== null ? '' : undefined}
      aria-hidden={leavingSince !== null || undefined}
      style={style}
    >
      {/* The row's own padding cannot shrink, so a plain box around it is what closes. */}
      <div>{children}</div>
    </div>
  );
}
