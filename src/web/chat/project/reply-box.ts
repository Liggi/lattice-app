/**
 * What a view changes about the reply box while it is on show. The box, its
 * drafts and the way it sends belong to the conversation page; with no view
 * using it, it is as it is under the transcript.
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ProjectModel } from './model';

/** What of it can be seen, or is asked for as the page is drawn. */
interface Shown {
  placeholder?: string;
  /** The open question a message sent now is about, without being the answer to it. */
  discusses?: string | null;
  /** The view shows these itself, so they are left out round the reply box. */
  hides?: { question?: boolean; unsent?: boolean; error?: boolean };
  /** The strip of running jobs over the box: left out when the view shows them itself, or folded into one line when there are several. */
  jobs?: 'hidden' | 'folded';
}
export interface ReplyBoxUse extends Shown {
  /** Sends what is in the box, `transmit` being what does it. Called once for each press of Send. */
  send?: (text: string, transmit: (text: string) => Promise<boolean>) => Promise<boolean>;
  /** Opens the question that is held over the box. The transcript does unless this is given. */
  openQuestion?: () => void;
}

const same = (a: Shown | null, b: Shown | null): boolean => a === b || (a !== null && b !== null
  && a.placeholder === b.placeholder && a.discusses === b.discusses
  && a.hides?.question === b.hides?.question && a.jobs === b.jobs && a.hides?.unsent === b.hides?.unsent && a.hides?.error === b.hides?.error);

/** The page's side of it. */
export function useReplyBoxHost(): { shown: Shown | null; latest: { readonly current: ReplyBoxUse | null }; use: (next: ReplyBoxUse | null) => void } {
  const latest = useRef<ReplyBoxUse | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  // Its functions are new every time the view is drawn, so only what can be seen draws the page again.
  const use = useCallback((next: ReplyBoxUse | null) => {
    latest.current = next;
    setShown((now) => (same(now, next) ? now : next));
  }, []);
  return { shown, latest, use };
}

/** A view's side of it: before anything is painted, and until it is null or the view goes. */
export function useReplyBox(project: Pick<ProjectModel, 'replyBox'>, next: ReplyBoxUse | null): void {
  const { use } = project.replyBox;
  // After every render, so that what is called is always the latest.
  useLayoutEffect(() => { use(next); });
  useLayoutEffect(() => () => use(null), [use]);
}
