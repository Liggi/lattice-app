import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import { isNews, lineKey, type Line } from '../../project/history';
import type { ProjectModel } from '../../project/model';
import { markLinesSeen, markSeen, readSeen, useSeen, type Seen } from '../../project/seen';
import { useProjectHistory, type ProjectHistory } from '../../project/use-history';
import { recentChanges, type Change } from './work';

export const linesOf = ({ reports, answer, latest }: Change): Line[] => {
  const all = [...reports.map(({ line }) => line), ...(answer ? [answer.line] : [])];
  return all.includes(latest) ? all : [...all, latest];
};

interface Updates {
  history: ProjectHistory;
  changes: Change[];
  /** It was new when the board came up, or has come since. */
  isNew: (line: Line) => boolean;
  /** Its words haven't been shown in any view. */
  isUnseen: (line: Line) => boolean;
  see: (lines: readonly Line[]) => void;
  loaded: boolean;
}

/**
 * What has happened since the user's message, with what is new to them first.
 * What was new when the board came up stays so until they leave it, so that
 * nothing moves while it is read. What has been seen is kept line by line, and
 * is the same for every view (`project/seen.ts`).
 */
export function useUpdates(project: ProjectModel): Updates {
  const { id, record, workers } = project;
  const history = useProjectHistory(id, project.events, project.ready);
  const { entries, lines, decisions } = history;
  const all = useMemo(() => recentChanges(record, workers, { entries, lines, decisions }), [record, workers, entries, lines, decisions]);
  const typed = entries.filter((entry) => entry.typed).at(-1)?.at, from = typed ?? entries[0]?.at ?? 0;
  useEffect(() => { if (typed) markSeen(id, typed); }, [id, typed]);
  // The transcript saves what it showed as it closes, which is just before this runs.
  const [arrived, setArrived] = useState<Seen | null>(null);
  useEffect(() => { setArrived(readSeen(id)); }, [id]);
  const shown = useSeen(id);
  const since = useCallback((seen: Seen): Seen => ({ ...seen, upTo: Math.max(seen.upTo, from) }), [from]);
  const isNew = (line: Line): boolean => arrived !== null && isNews(line, since(arrived));
  // A reply that has been read gives way to the latest one, as it is only in the conversation that it still says something.
  const latestReply = all.find(({ latest }) => latest.kind === 'coordinator');
  const changes = all.filter((change) => change.latest.kind !== 'coordinator' || change === latestReply || isNew(change.latest));
  const isUnseen = (line: Line): boolean => isNews(line, since(shown));
  const see = useCallback((seen: readonly Line[]) => markLinesSeen(id, Object.fromEntries(seen.map((line) => [lineKey(line), line.at]))), [id]);
  return { history, changes, isNew, isUnseen, see, loaded: history.loaded && arrived !== null };
}

/** Calls `see` with the lines whose words have been wholly on screen in `frame`. Each is on an element with its key in `data-line`. */
export function useSight(frame: RefObject<HTMLElement | null>, lines: readonly Line[], see: (lines: readonly Line[]) => void): void {
  const keys = lines.map(lineKey).join(' ');
  useEffect(() => {
    const root = frame.current;
    if (!root || !keys) return;
    const byKey = new Map(lines.map((line) => [lineKey(line), line])), inSight = new Set<Element>();
    const save = (): void => {
      if (!document.hidden) see([...inSight].flatMap((node) => byKey.get((node as HTMLElement).dataset.line!) ?? []));
    };
    const observer = new IntersectionObserver((entries) => {
      for (const { target, intersectionRatio } of entries) {
        if (intersectionRatio > 0.98) inSight.add(target); else inSight.delete(target);
      }
      save();
    }, { root, threshold: [0, 0.99] });
    for (const node of root.querySelectorAll<HTMLElement>('[data-line]')) if (byKey.has(node.dataset.line!)) observer.observe(node);
    document.addEventListener('visibilitychange', save);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', save); };
    // The keys say which lines they are.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, keys, see]);
}

/** Keeps what is being read where it is when something comes in above it. Safari doesn't by itself. */
export function useSteadyScroll(frame: RefObject<HTMLElement | null>): void {
  const [held] = useState<{ node: Element | null; y: number }>({ node: null, y: 0 });
  const hold = useCallback((): void => {
    const root = frame.current;
    held.node = null;
    if (!root || root.scrollTop <= 0) return;
    const { top } = root.getBoundingClientRect();
    for (const node of root.querySelectorAll('h2, h3, [data-row]')) {
      const { y } = node.getBoundingClientRect();
      if (y < top) continue;
      Object.assign(held, { node, y: y - top });
      return;
    }
  }, [frame, held]);
  useEffect(() => {
    const root = frame.current!;
    root.addEventListener('scroll', hold);
    return () => root.removeEventListener('scroll', hold);
  }, [frame, hold]);
  useLayoutEffect(() => {
    const root = frame.current!;
    if (held.node?.isConnected) root.scrollTop += held.node.getBoundingClientRect().y - root.getBoundingClientRect().top - held.y;
    hold();
  });
}
