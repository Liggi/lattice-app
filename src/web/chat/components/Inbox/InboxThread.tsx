/**
 * An outside item as a chat: its messages (the source's on the left, the
 * user's as bubbles on the right), the composer at the foot while the source
 * works on a reply, and the source heading's sync control.
 */

import { type JSX, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, EyeOff, Loader2, RefreshCw } from 'lucide-react';
import type { InboxItem, InboxTurn } from '@/types/inbox-feed';
import { dismissPluginItem, InboxReply, QUIET, type InboxOutcome, type RunAction } from './InboxActions';
import { shortClock } from './inbox-view';

/** The outcome label a working card's Hide leaves until the feed drops the item. */
const HIDDEN = 'Hidden';

/** What an outside source calls itself in its turns: `Fleet` for a source whose section icon is `fleet`. */
function sourceName(item: InboxItem): string {
  return item.section?.icon === 'fleet' ? 'Fleet' : item.section?.label ?? item.projectTitle;
}

/**
 * What a working item's source is doing, as a row's second line: on the
 * user's reply until the source has written again, and after that on the task.
 */
export function workingWords(item: InboxItem): string {
  const last = item.thread?.[item.thread.length - 1];
  return last && last.from === 'source' && item.thread!.some((t) => t.from === 'you') ? 'Still working on this task' : 'Working on your reply';
}

/** One message of the chat: the source's as plain text on the left, the user's as a bubble on the right. */
function Turn({ turn, now }: { turn: InboxTurn; now: number }): JSX.Element {
  const mine = turn.from === 'you';
  const when = shortClock(turn.at, now);
  const paragraphs = turn.text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  if (mine) {
    return (
      <div data-inbox-turn="you" className="flex flex-col items-end gap-1 pl-12">
        <div className="max-w-full whitespace-pre-line break-words rounded-2xl bg-surface px-3.5 py-2 text-[14px] leading-[1.55] text-fg">{turn.text}</div>
        <span className="pr-1 text-[12px] tabular-nums text-fg-3">{turn.via ? `${when}, in ${turn.via}` : when}</span>
      </div>
    );
  }
  return (
    <div data-inbox-turn="source" className="flex flex-col gap-1 pr-12">
      <span className="text-[12px] tabular-nums text-fg-3">{when}</span>
      <div className="flex flex-col gap-2 break-words text-[14px] leading-[1.6] text-fg/90">
        {paragraphs.map((line, i) => <p key={i}>{line}</p>)}
      </div>
    </div>
  );
}

/** The messages on an outside item's thread, oldest first, as a chat. */
export function ThreadTrail({ item, now }: { item: InboxItem; now: number }): JSX.Element | null {
  const turns = item.thread ?? [];
  if (!turns.length) return null;
  return (
    <section className="flex flex-col gap-5" data-testid="inbox-thread" aria-label="Conversation on this task">
      {turns.map((turn, i) => <Turn key={`${turn.at}-${i}`} turn={turn} now={now} />)}
    </section>
  );
}

/**
 * The foot of the chat while the source works on what the user sent: a line
 * saying so with a way to put the item away until the source asks again, then
 * the box to send it more. It stays at the bottom of the pane, as a chat's
 * composer does.
 */
export function WorkingCard({ item, outcome, run, now }: { item: InboxItem; outcome?: InboxOutcome; run: RunAction; now: number }): JSX.Element | null {
  const [hiding, setHiding] = useState(false);
  const working = item.working;
  if (!working) return null;
  const action = item.action?.kind === 'plugin' ? item.action : null;
  const hidden = outcome?.state === 'held' && outcome.label === HIDDEN;
  const source = sourceName(item);
  const lastYou = [...(item.thread ?? [])].reverse().find((t) => t.from === 'you');
  // The chat above already shows when the user sent it; a second clock only helps once they differ.
  const showSince = !lastYou || Math.abs(working.since - lastYou.at) > 5 * 60_000;
  return (
    <section className="flex flex-col gap-2" data-testid="inbox-working">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-1 text-[12.5px] leading-5 text-fg-3">
        <span className="flex min-w-0 items-center gap-2">
          <Loader2 size={13} strokeWidth={1.8} aria-hidden="true" className="shrink-0 animate-spin [animation-duration:2.4s]" />
          <span className="min-w-0 break-words">{working.label ?? `${source} is ${workingWords(item).replace(/^./, (c) => c.toLowerCase())}`}{showSince ? `, since ${shortClock(working.since, now)}` : ''}</span>
        </span>
        <span className="-ml-2 flex items-center gap-1 md:-mr-2 md:ml-auto">
          {working.url && (
            <a href={working.url} target="_blank" rel="noopener noreferrer" className={`${QUIET} !py-0.5 !text-[12.5px] !no-underline`} style={{ color: 'var(--color-fg-3)' }}>
              Watch the run<ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}
          {hidden ? (
            <span className="flex items-center gap-1.5 px-2 text-fg-3" data-testid="inbox-working-hidden">
              <EyeOff size={13} strokeWidth={1.75} aria-hidden="true" />Hidden until {source} asks again
            </span>
          ) : action?.dismissible !== false && (
            <button
              type="button"
              className={`${QUIET} !py-0.5 !text-[12.5px]`}
              disabled={hiding}
              title={`Take it off the list; it comes back when ${source} asks again`}
              onClick={() => {
                setHiding(true);
                void run(item, HIDDEN, () => dismissPluginItem(item.id)).finally(() => setHiding(false));
              }}
            >
              <EyeOff size={13} strokeWidth={1.75} aria-hidden="true" />Hide until {source} asks again
            </button>
          )}
        </span>
      </div>
      {action && !hidden && (
        <InboxReply item={item} run={run} placeholder={`Message ${source}…`} label={`Message ${source}`} />
      )}
      {outcome?.state === 'error' && <p className="text-[12.5px] text-rose-400">{outcome.message}</p>}
    </section>
  );
}

/**
 * An outside item as a chat that fills the pane: what it is on top, the
 * messages scrolling beneath with the newest in view, and at the foot either
 * the source's open question (`children`) or, while it works, the composer.
 */
export function Conversation({ item, top, foot, children, now }: { item: InboxItem; top: JSX.Element; foot: JSX.Element | null; children?: JSX.Element | null; now: number }): JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const turns = item.thread?.length ?? 0;
  const working = Boolean(item.working);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // The newest message in view; an open question taller than the pane starts at its top, not its foot.
    const card = el.querySelector<HTMLElement>('[data-testid="inbox-card"]');
    const end = el.scrollHeight - el.clientHeight;
    el.scrollTop = card ? Math.min(end, el.scrollTop + card.getBoundingClientRect().top - el.getBoundingClientRect().top - 16) : end;
  }, [item.id, turns, working]);
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col" data-testid="inbox-detail">
      <div className="shrink-0 border-b border-line/70">
        <div className="mx-auto w-full max-w-[760px] px-4 py-3.5 md:px-8">{top}</div>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col justify-end gap-5 px-4 py-6 md:px-8">
          <ThreadTrail item={item} now={now} />
          {children}
        </div>
      </div>
      {foot && (
        <div className="shrink-0">
          <div className="mx-auto w-full max-w-[760px] px-4 pb-5 pt-1 md:px-8">{foot}</div>
        </div>
      )}
    </div>
  );
}

/** Asks the plugin to read its source again now. */
export async function syncPlugin(pluginId: string): Promise<void> {
  const response = await fetch('/api/inbox/plugin-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pluginId }),
  });
  if (!response.ok) {
    const parsed = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(parsed?.error ?? `HTTP ${response.status}`);
  }
}

/**
 * A quiet refresh mark at the end of an outside source's heading; hovering
 * says when Lattice last read it. A click reads the source again, spinning
 * until it has, then reloads the feed.
 */
export function SyncControl({ label, syncedAt, now, pluginId, onChanged }: {
  label: string;
  syncedAt: number;
  now: number;
  pluginId?: string;
  onChanged?: () => void;
}): JSX.Element {
  const [syncing, setSyncing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const inFlight = useRef(false);
  const sync = () => {
    if (!pluginId || inFlight.current) return;
    inFlight.current = true;
    setSyncing(true);
    setFailed(null);
    syncPlugin(pluginId)
      .then(() => onChanged?.(), (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)))
      .finally(() => { inFlight.current = false; setSyncing(false); });
  };
  return (
    <span className="group relative -mt-0.5 flex shrink-0">
      <button
        type="button"
        aria-label={`Sync ${label} now`}
        aria-busy={syncing || undefined}
        data-inbox-sync
        disabled={!pluginId}
        onClick={sync}
        className="grid h-6 w-6 place-items-center rounded-md text-fg-3/80 hover:bg-white/[0.06] hover:text-fg-2 cursor-pointer"
      >
        <RefreshCw size={12.5} strokeWidth={1.9} aria-hidden="true" className={syncing ? 'animate-spin' : undefined} />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute right-full top-1/2 z-10 mr-1.5 -translate-y-1/2 hidden whitespace-nowrap rounded-md border border-line-2 bg-surface px-2.5 py-1.5 text-[12px] text-fg-2 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.8)] group-hover:block"
      >
        {syncing ? `Syncing with ${label}…` : failed ? `Could not sync: ${failed}` : `Synced with ${label} at ${shortClock(syncedAt, now)}`}
      </span>
    </span>
  );
}
