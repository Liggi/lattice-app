/**
 * The tray's one list. A card's words go straight to its project; its answers,
 * when it has any, are buttons under them. An answer waits a few seconds with
 * Undo in the same place, as it does wherever else a question is answered.
 */

import { type JSX, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, BookCheck, Check, ChevronDown, ChevronRight, CircleHelp, Eye, GitFork, KeyRound, Lightbulb, type LucideIcon, MessageSquareReply, Play, Puzzle } from 'lucide-react';
import type { InboxItem, InboxItemRequestKind } from '@/types/inbox-feed';
import type { DecisionRecord } from '@/types/decision-collection';
import { useRefreshInbox } from '../../hooks/useInboxFeed';
import { LeavingRow, useLeavingRows } from '../../hooks/useLeavingRows';
import { questionHref } from '../ConversationView/message-jump';
import { decisionsUrl, recommendationOf } from '../Decision/Collection/collection';
import { holdReply, undoReply } from '../InsightsPanel/YourCalls';
import { runPluginOption, dismissPluginItem } from '../Inbox/InboxActions';
import { answering, type TrayEntry } from './tray';

const ICONS: Record<InboxItemRequestKind, LucideIcon> = {
  'go-ahead': Play, decision: GitFork, review: Eye, access: KeyRound, info: CircleHelp, reply: MessageSquareReply,
};

const idOf = (entry: TrayEntry): string => entry.id;

export function TrayList({ entries, loaded, onLeave }: { entries: TrayEntry[]; loaded: boolean; onLeave: () => void }): JSX.Element {
  const rows = useLeavingRows('notifications', entries, idOf, loaded);
  const navigate = useNavigate();
  const go = (to: string): void => {
    onLeave();
    void navigate(to);
  };
  if (!loaded) return <p className="tray-empty">Checking</p>;
  if (rows.length === 0) return <p className="tray-empty">Nothing waiting on you</p>;
  return (
    <>
      {rows.map(({ id, item: entry, leavingSince }) => (
        <LeavingRow key={id} leavingSince={leavingSince} className="tray-row">
          {entry.kind === 'question' && <Question record={entry.record} go={go} />}
          {entry.kind === 'item' && <Item item={entry.item} go={go} />}
          {entry.kind === 'badge' && <Card icon={entry.pluginId === 'agent-messages' ? MessageSquareReply : BookCheck} name={entry.label} words={entry.text} onOpen={() => go(entry.to)} quiet={!entry.counts} />}
        </LeavingRow>
      ))}
    </>
  );
}

/** Minutes, hours or days, whole. */
function age(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / (24 * 60))}d`;
}

function Card({ icon: Icon, name, at, words, note, quiet = false, onOpen, children }: {
  icon: LucideIcon; name: string; at?: number; words: string; note?: string | null; quiet?: boolean; onOpen: () => void; children?: ReactNode;
}): JSX.Element {
  return (
    <article className="tray-card" data-testid="tray-card" data-quiet={quiet || undefined}>
      <button type="button" className="tray-main" onClick={onOpen}>
        <span className="tray-meta"><Icon size={16} aria-hidden /><span>{name}</span><ChevronRight size={13} aria-hidden />{at !== undefined && <time>{age(at)}</time>}</span>
        <strong>{words}</strong>
        {note && <span className="tray-note">{note}</span>}
      </button>
      {children}
    </article>
  );
}

/** Runs one action at a time, and says so when it could not be done. */
function useAct(): { busy: boolean; error: string | null; act: (work: () => Promise<unknown>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useRefreshInbox();
  const act = async (work: () => Promise<unknown>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await work(); } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); refresh(); }
  };
  return { busy, error, act };
}

const Failed = ({ children }: { children: string | null }): JSX.Element | null => (children ? <p role="alert" className="tray-error">{children}</p> : null);

function Question({ record, go }: { record: DecisionRecord; go: (to: string) => void }): JSX.Element {
  const { asked, held, project, conversationId } = record;
  const { busy, error, act } = useAct();
  const [unfolded, setUnfolded] = useState(false);
  const opened = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => { if (unfolded) showWhole(opened.current); }, [unfolded]);
  const way = answering(record);
  const idea = record.group === 'ideas';
  const reply = (kind: 'answer' | 'dismiss', text: string) => void act(() => holdReply(conversationId, { kind, decision: asked.id }, text));
  const facts = asked.context?.length ? asked.context : [asked.detail ?? record.background].filter((fact): fact is string => Boolean(fact));
  const name = project.name;

  return (
    <Card icon={idea ? Lightbulb : ICONS[asked.requestKind ?? 'decision']} name={name} at={record.since} words={asked.question} note={unfolded && !held ? null : facts[0]} quiet={idea} onOpen={() => go(questionHref(conversationId, asked.id))}>
      {held ? (
        <div className="tray-acts" role="status">
          <Check size={15} aria-hidden /><span className="tray-chosen">{held.kind === 'dismiss' ? 'Dismissed' : held.kind === 'changes' ? 'Changes asked for' : held.answer}</span>
          <button type="button" className="tray-link" disabled={busy} onClick={() => void act(() => undoReply(conversationId, held.id))}>Undo</button>
        </div>
      ) : (
        <>
          {way === 'unfold' && unfolded && <Unfolded at={opened} record={record} facts={facts} busy={busy} onAnswer={(text) => reply('answer', text)} />}
          <div className="tray-acts">
            {way === 'buttons' && asked.options.map(({ label }) => <button key={label} type="button" className="tray-answer" disabled={busy} onClick={() => reply('answer', label)}>{label}</button>)}
            {way === 'unfold' && <button type="button" className="tray-link" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>{unfolded ? 'Show less' : 'Answer here'}<ChevronDown size={14} aria-hidden className={unfolded ? 'rotate-180' : ''} /></button>}
            {way === 'review' && <button type="button" className="tray-link" onClick={() => go(decisionsUrl({ topic: record.topic }))}>{asked.artifact?.label ?? 'See the details'}<ArrowUpRight size={14} aria-hidden /></button>}
            {idea && <button type="button" className="tray-skip" disabled={busy} onClick={() => reply('dismiss', '')}>Dismiss</button>}
          </div>
        </>
      )}
      <Failed>{error ?? record.failed}</Failed>
    </Card>
  );
}

/** Moves a card that has outgrown the list up to the heading, so its answers show together. One that fits stays where it is. */
function showWhole(part: HTMLElement | null): void {
  const card = part?.closest('.tray-card')?.getBoundingClientRect();
  const list = part?.closest('.tray-scroll');
  if (!card || !list) return;
  const view = list.getBoundingClientRect();
  if (card.bottom <= view.bottom) return;
  // Its own rule goes under the heading's.
  list.scrollBy({ top: card.top - view.top + 1, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** All there is to know before answering, then each answer with what it sets in motion. */
function Unfolded({ at, record, facts, busy, onAnswer }: { at: RefObject<HTMLDivElement | null>; record: DecisionRecord; facts: string[]; busy: boolean; onAnswer: (text: string) => void }): JSX.Element {
  const { asked } = record;
  const [words, setWords] = useState('');
  const recommended = asked.recommendation ? recommendationOf(record) : null;
  return (
    <div ref={at} className="tray-unfolded">
      {facts.map((fact) => <p key={fact}>{fact}</p>)}
      {recommended && <p>{recommended}</p>}
      {asked.evidence?.map((line) => <p key={line}>{line}</p>)}
      {asked.ifUnanswered && <p>{asked.ifUnanswered}</p>}
      {asked.options.length > 0 ? (
        <div className="tray-options">
          {asked.options.map((option) => (
            <button key={option.label} type="button" disabled={busy} onClick={() => onAnswer(option.label)}>
              <span>{option.label}{option.recommended && <em>Recommended</em>}</span>
              {option.consequence && <small>{option.consequence}</small>}
            </button>
          ))}
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); if (words.trim()) onAnswer(words.trim()); }}>
          <textarea rows={2} value={words} onChange={(event) => setWords(event.target.value)} aria-label="Your answer" placeholder="Your answer" />
          <button type="submit" className="tray-answer" disabled={busy || !words.trim()}>Send</button>
        </form>
      )}
    </div>
  );
}

function Item({ item, go }: { item: InboxItem; go: (to: string) => void }): JSX.Element {
  const { busy, error, act } = useAct();
  const { action } = item;
  const plugin = action?.kind === 'plugin' ? action : null;
  // An answer is offered here only when the card shows all there is to it.
  const inPlace = plugin && !item.artifact && !item.metrics?.length && !item.thread?.length && (item.context?.length ?? 0) <= 1
    && plugin.options.length <= 3 && plugin.options.every((option) => !option.question && !option.description && option.label.length <= 28);
  const Icon = item.requestKind ? ICONS[item.requestKind] : item.priority ? Bell : Puzzle;
  return (
    <Card icon={Icon} name={item.section?.label ?? item.projectTitle} at={item.since} words={item.title} note={item.context?.[0] ?? item.detail ?? item.subtitle} quiet={!item.priority}
      onOpen={() => go(item.href?.startsWith('/') ? item.href : `/inbox?item=${encodeURIComponent(item.id)}`)}>
      {plugin && (inPlace || !item.priority) && (
        <div className="tray-acts">
          {inPlace && plugin.options.map(({ id, label }) => <button key={id} type="button" className="tray-answer" disabled={busy} onClick={() => void act(() => runPluginOption(plugin.pluginId, plugin.itemId, id))}>{label}</button>)}
          {!item.priority && plugin.dismissible !== false && <button type="button" className="tray-skip" disabled={busy} onClick={() => void act(() => dismissPluginItem(item.id))}>Dismiss</button>}
        </div>
      )}
      <Failed>{error}</Failed>
    </Card>
  );
}
