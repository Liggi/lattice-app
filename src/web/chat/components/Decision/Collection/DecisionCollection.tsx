/**
 * The Inbox's Decisions tab: every choice agents have put to the user, across
 * projects or in one of them (`types/decision-collection.ts`). On the left the
 * ones work waits on, then the ones only for consideration, set aside or back
 * with the agent; on the right the one selected, to answer, put away or send
 * back. A reply is held a few seconds before it goes (`held-replies.ts`) and
 * can be undone from any page until then.
 */
import { type JSX, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ChevronRight, CirclePause, Clock3, History, ListChecks, MessageSquare, Undo2, X } from 'lucide-react';
import type { DecisionGroup, DecisionRecord } from '@/types/decision-collection';
import { inboxFeedQueryKey, useInboxFeed, useRefreshInbox } from '../../../hooks/useInboxFeed';
import { useConversations } from '../../../contexts/ConversationsContext';
import { conversationTitle } from '../../CommandPalette/command-palette-search';
import { ProjectMark } from '../../shared/ProjectMark';
import { NavTabCount } from '../../shared/NavCount';
import { ViewableImage } from '../../MessageList/ImageViewer';
import { ArtifactBlock, ContextBlock, MetricsBlock } from '../../Inbox/InboxActions';
import { holdReply, undoReply } from '../../InsightsPanel/YourCalls';
import { restoreQuestion, setAsideQuestion } from '../DecisionAskCard';
import { decisionsUrl, GROUP_TITLES, inboxCounts, lineOf, picturesOf, recommendationOf } from './collection';
import '../../shared/stepped-list.css';
import './collection.css';

const NO_RECORDS: readonly DecisionRecord[] = [];
const ACTIVE: readonly DecisionGroup[] = ['waiting', 'ideas', 'later', 'review'];
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The project panel's way into its questions. The ones work waits on are answered in the panel itself, below this. */
export function ProjectDecisions({ project }: { project: string }): JSX.Element {
  const navigate = useNavigate();
  const { data } = useInboxFeed();
  const mine = (data?.decisions ?? NO_RECORDS).filter((record) => record.project.id === project && !record.held);
  const waiting = mine.filter((record) => record.group === 'waiting').length;
  const ideas = mine.filter((record) => record.group === 'ideas');
  return (
    <section className="dc-entry" aria-label="Project decisions" data-testid="project-decisions">
      <button type="button" onClick={() => void navigate(decisionsUrl({ project }))}>
        <ListChecks size={18} aria-hidden /><strong>Decisions</strong><ChevronRight size={16} aria-hidden />
      </button>
      {waiting > 0 && <p className="dc-waiting">{waiting} awaiting your decision</p>}
      {waiting === 0 && ideas.length > 0 && (
        <>
          <p>For consideration</p>
          {ideas.slice(0, 2).map(({ topic, title }) => (
            <button key={topic} type="button" onClick={() => void navigate(decisionsUrl({ project, topic }))}>
              <span>{title}</span><ChevronRight size={15} aria-hidden />
            </button>
          ))}
        </>
      )}
    </section>
  );
}

export function DecisionsTab({ active, onClick }: { active: boolean; onClick: () => void }): JSX.Element {
  const { decisions } = inboxCounts(useInboxFeed().data);
  return (
    <button type="button" role="tab" aria-selected={active} data-testid="inbox-section-decisions" onClick={onClick}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] transition-colors cursor-pointer ${active ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:text-fg hover:bg-surface/60'}`}>
      <span>Decisions</span><NavTabCount n={decisions} />
    </button>
  );
}

function Pictures({ label, images }: { label: string; images: ReadonlyArray<{ src: string; caption?: string }> }): JSX.Element {
  return (
    <div className="dc-pictures">
      {images.map(({ src, caption = '' }) => (
        <ViewableImage key={src} src={src} alt={caption ? `${label}, ${caption}` : label}>
          <span className="dc-picture"><img src={src} alt={caption ? `${label}, ${caption}` : label} /></span>
          {caption && <span>{caption}</span>}
        </ViewableImage>
      ))}
    </div>
  );
}

/** What the user is part-way through doing to a question; choosing an option is the third. */
type Writing = 'answer' | 'changes';

interface DetailActions {
  reply: (kind: 'answer' | 'dismiss' | 'changes', text: string) => Promise<void>;
  later: () => Promise<void>;
  restore: () => Promise<void>;
}

function Detail({ record, actions, error }: { record: DecisionRecord; actions: DetailActions; error: string | null }): JSX.Element {
  const navigate = useNavigate();
  const { asked, group, note } = record;
  const answerable = !record.held && (group === 'waiting' || group === 'ideas' || group === 'later');
  const [choice, choose] = useState<string | null>(null);
  const [writing, write] = useState<Writing | null>(null);
  const [words, setWords] = useState('');
  const [draft, setDraft] = useState<string | undefined>();
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (writing) input.current?.focus(); }, [writing]);
  const run = (action: () => Promise<void>): void => {
    setSending(true);
    void action().finally(() => setSending(false));
  };

  const { byOption, rest } = useMemo(() => picturesOf(asked.options, asked.artifact?.images ?? []), [asked]);
  const artifact = asked.artifact && (asked.artifact.images ? (rest.length > 0 ? { ...asked.artifact, images: rest } : undefined) : asked.artifact);
  // An edited draft goes with the option it is for, as in Work.
  const drafted = asked.options.find((option) => option.recommended) ?? asked.options[0];
  const edited = draft !== undefined && draft !== asked.artifact?.body;
  const answerWith = (label: string): string => (edited && label === drafted?.label ? `${label}\n\nEdited draft:\n${draft}` : label);
  const recommendation = recommendationOf(record);
  const typing: Writing | null = writing ?? (answerable && asked.options.length === 0 ? 'answer' : null);

  const plain = (icon: ReactNode, label: string, onClick: () => void) => (
    <button type="button" disabled={sending} onClick={onClick}>{icon}{label}</button>
  );
  const dismiss = plain(<X size={16} aria-hidden />, 'Dismiss', () => run(() => actions.reply('dismiss', '')));
  const setAside = group === 'later'
    ? plain(<Undo2 size={16} aria-hidden />, 'Restore', () => run(actions.restore))
    : plain(<Clock3 size={16} aria-hidden />, 'Later', () => run(actions.later));

  return (
    <>
      <article className="dc-article" data-message-id={record.topic} data-testid="decision-detail">
        <header>
          <p>
            <button type="button" className="dc-project" title="Open the conversation" onClick={() => void navigate(`/c/${record.conversationId}`)}>
              <ProjectMark seed={record.project.id} kind={record.project.kind} bare size={14} />{record.project.name}
            </button>
            <span>{GROUP_TITLES[group]}</span>
          </p>
          <h1>{record.title}</h1>
          {record.title !== asked.question && <p>{asked.question}</p>}
          {group === 'waiting' && record.holding && <p className="dc-waiting">{record.holding}</p>}
          {note && <p className="dc-note">{note}</p>}
          {asked.change && <p className="dc-update" role="status"><strong>Updated</strong> {asked.change}</p>}
          {(error ?? record.failed) && <p role="alert" className="dc-error">{error ?? `Your reply could not be sent: ${record.failed}`}</p>}
        </header>
        <div className="dc-material">
          <ContextBlock bullets={asked.context} fallback={asked.detail ?? record.background} />
          <MetricsBlock metrics={asked.metrics} />
          {artifact && <ArtifactBlock artifact={artifact} draftValue={draft} onDraftChange={answerable && artifact.editable ? setDraft : undefined} />}
        </div>
        {asked.options.length > 0 && (
          <fieldset disabled={!answerable || sending}>
            <legend className="sr-only">Options for {record.title}</legend>
            {asked.options.map(({ label, consequence }) => (
              <div key={label} className="dc-option">
                <label>
                  <input type="radio" name={asked.id} checked={(choice ?? record.held?.answer ?? record.answer) === label} aria-label={label}
                    onChange={() => { choose(label); write(null); }} />
                  <span><strong>{label}</strong>{consequence}</span>
                </label>
                {byOption.has(label) && <Pictures label={label} images={byOption.get(label)!} />}
              </div>
            ))}
          </fieldset>
        )}
        {(recommendation || asked.evidence || asked.ifUnanswered) && (
          <div className="dc-context">
            {recommendation && <p>{recommendation}</p>}
            {asked.evidence?.map((line) => <p key={line}>{line}</p>)}
            {answerable && asked.ifUnanswered && <p>If you don’t answer: {asked.ifUnanswered}</p>}
          </div>
        )}
        {answerable && asked.options.length > 0 && writing !== 'answer' && (
          <button type="button" className="dc-own" onClick={() => { choose(null); setWords(''); write('answer'); }}>Answer in your own words</button>
        )}
      </article>
      {(answerable || record.restorable) && (
        <footer className="dc-actions">
          {!answerable ? (
            <div>{plain(<Undo2 size={16} aria-hidden />, 'Restore', () => run(actions.restore))}</div>
          ) : typing ? (
            <form onSubmit={(e) => { e.preventDefault(); const text = words.trim(); if (text) run(() => actions.reply(typing, text)); }}>
              <textarea ref={input} aria-label={typing === 'changes' ? 'What should change?' : 'Your answer'} rows={2}
                placeholder={typing === 'changes' ? 'What should change?' : 'Your answer'} value={words} onChange={(e) => setWords(e.target.value)} />
              <div>
                {writing ? plain(null, 'Cancel', () => { write(null); setWords(''); }) : <>{setAside}{dismiss}</>}
                <button className="dc-primary" disabled={sending || !words.trim()} title={words.trim() ? undefined : 'Write something first'}>
                  {typing === 'changes' ? 'Request changes' : 'Send answer'}
                </button>
              </div>
            </form>
          ) : choice !== null ? (
            <div>
              {plain(null, 'Cancel', () => choose(null))}
              <button type="button" className="dc-primary" disabled={sending} onClick={() => run(() => actions.reply('answer', answerWith(choice)))}>Choose {choice}</button>
            </div>
          ) : (
            <div>
              {setAside}
              {dismiss}
              {plain(<MessageSquare size={15} aria-hidden />, 'Request changes', () => { setWords(''); write('changes'); })}
            </div>
          )}
        </footer>
      )}
    </>
  );
}

function DecisionRow({ record, showProject, selected, open, restore }: {
  record: DecisionRecord; showProject: boolean; selected: boolean; open: () => void; restore: () => void;
}): JSX.Element {
  const { group, title, project, topic } = record;
  const line = lineOf(record), cover = (group === 'waiting' || group === 'ideas') && record.asked.artifact?.images?.[0];
  const canRestore = record.restorable && group !== 'review';
  return (
    <div className="dc-line stepped-row" data-topic={topic} data-group={group} aria-current={selected || undefined}>
      <button type="button" className="dc-row stepped-pad" onClick={open}>
        {cover && <img className="dc-cover" src={cover.src} alt="" />}
        {group === 'waiting' && <CirclePause className="dc-waiting" size={21} aria-hidden />}
        <span className="dc-copy">
          <strong>{title}</strong>
          {line && <span>{line}</span>}
          {showProject && <small><ProjectMark seed={project.id} kind={project.kind} bare size={14} />{project.name}</small>}
        </span>
        {group === 'history' && <time dateTime={new Date(record.since).toISOString()}>{new Date(record.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</time>}
        {!canRestore && <ChevronRight size={16} aria-hidden />}
      </button>
      {canRestore && <button type="button" className="dc-restore" onClick={restore}>Restore</button>}
    </div>
  );
}

function heldLine({ held }: DecisionRecord): string {
  return held?.kind === 'dismiss' ? 'Dismissed without choosing' : held?.kind === 'changes' ? 'Changes requested' : `You chose ${held?.answer}`;
}

async function readHistory(project: string | null): Promise<DecisionRecord[]> {
  const response = await fetch('/api/inbox/decisions/history' + (project ? `?project=${encodeURIComponent(project)}` : ''));
  if (!response.ok) throw new Error(`History could not be read (${response.status})`);
  return (await response.json() as { decisions: DecisionRecord[] }).decisions;
}

export function DecisionCollection(): JSX.Element {
  const [params, set] = useSearchParams();
  const project = params.get('project');
  const history = params.has('history');
  // A link to an Inbox item written before Decisions had its own list names the card.
  const topic = params.get('topic') ?? params.get('item')?.replace(/^decision:.*:/, '') ?? null;
  const feed = useInboxFeed();
  const refresh = useRefreshInbox();
  const past = useQuery({ queryKey: [...inboxFeedQueryKey, 'decision-history', project], queryFn: () => readHistory(project), enabled: history });
  const { conversations } = useConversations();
  const [error, setError] = useState<{ topic: string; text: string } | null>(null);

  const all = history ? past.data ?? NO_RECORDS : feed.data?.decisions ?? NO_RECORDS;
  const records = all.filter((record) => !project || record.project.id === project);
  const listed = records.filter((record) => !record.held);
  const groups: readonly DecisionGroup[] = history ? ['history'] : ACTIVE;
  const by = (key: DecisionGroup) => listed.filter((record) => record.group === key);
  const opened = topic ? listed.find((record) => record.topic === topic || record.asked.id === topic) : undefined;
  const current = opened ?? (history ? undefined : [...by('waiting'), ...by('ideas')][0]);
  const loading = history ? past.isLoading : feed.isLoading;
  const unread = history ? past.error : feed.error;
  const scoped = project ? conversations.find((conversation) => conversation.conversationId === project) : undefined;
  const scopeName = all.find((record) => record.project.id === project)?.project.name ?? (scoped && conversationTitle(scoped)) ?? 'This project';

  const show = (next: { topic?: string; history?: boolean; project?: null }) => {
    set((prev) => {
      const to = new URLSearchParams(prev);
      to.set('tab', 'decisions');
      to.delete('item');
      if (next.topic) to.set('topic', next.topic); else to.delete('topic');
      if (next.history) to.set('history', '1'); else to.delete('history');
      if (next.project === null) to.delete('project');
      return to;
    }, { replace: true });
  };
  const act = async ({ topic: about }: DecisionRecord, action: () => Promise<unknown>, back = true): Promise<void> => {
    setError(null);
    try {
      await action();
      if (back) show({ history });
    } catch (err) {
      setError({ topic: about, text: messageOf(err) });
    }
    refresh();
  };
  const restore = (record: DecisionRecord) => act(record, () => restoreQuestion(record.conversationId, record.asked.id));
  const back = () => { if (opened) show({ history }); else if (history) show({}); };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLTextAreaElement)) back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="dc-view" data-open={opened ? '' : undefined} data-testid="decisions">
      <section className="dc-index" aria-label="Decision list">
        {history && <button type="button" className="dc-link" onClick={() => show({})}><ArrowLeft size={16} aria-hidden />Decisions</button>}
        {project && (
          <button type="button" className="dc-scope" aria-label={`Only ${scopeName}. Show all projects`} title="Show all projects" onClick={() => show({ history, project: null })}>
            <ProjectMark seed={project} kind="project" bare size={14} />{scopeName}<X size={15} aria-hidden />
          </button>
        )}
        {error && error.topic !== current?.topic && <p role="alert" className="dc-error">{error.text}</p>}
        {unread && <p role="alert" className="dc-error">Decisions could not be loaded: {messageOf(unread)}</p>}
        {records.filter((record) => record.held).map((record) => (
          <div key={record.topic} className="dc-receipt" role="status">
            <span>{record.title}<small>{heldLine(record)}</small></span>
            <button type="button" onClick={() => void act(record, () => undoReply(record.conversationId, record.held!.id), false)}><Undo2 size={15} aria-hidden />Undo</button>
          </div>
        ))}
        {!loading && topic && !opened && !records.some((record) => record.held && record.topic === topic) && (
          <p className="dc-empty">That question is not open any more{history ? '' : '. Look for it in History'}</p>
        )}
        {!loading && !unread && groups.map((key) => {
          const rows = by(key);
          if (!rows.length && key !== 'waiting' && key !== 'history') return null;
          return (
            <section key={key} data-group={key}>
              <h2 className={key === 'waiting' && rows.length ? 'dc-waiting' : undefined}>{GROUP_TITLES[key]}</h2>
              {rows.length > 0 ? (
                <div className="dc-panel stepped-panel">
                  {rows.map((record) => (
                    <DecisionRow key={record.asked.id} record={record} showProject={!project} selected={record === current}
                      open={() => show({ topic: record.topic, history })} restore={() => void restore(record)} />
                  ))}
                </div>
              ) : <p className="dc-empty"><Check size={16} aria-hidden />{history ? 'No decisions in history' : 'No open requests'}</p>}
            </section>
          );
        })}
        {!history && <button type="button" className="dc-link" onClick={() => show({ history: true })}>
          <History size={16} aria-hidden />History<ChevronRight size={15} aria-hidden />
        </button>}
      </section>
      {current && (
        <aside className="dc-detail" aria-label="Decision details">
          <button type="button" className="dc-back" onClick={back}><ArrowLeft size={16} aria-hidden />{history ? 'History' : 'Decisions'}</button>
          {/* A new version is another card: what was half done to the old one goes. */}
          <Detail key={current.asked.id} record={current} error={error?.topic === current.topic ? error.text : null} actions={{
            reply: (kind, text) => act(current, () => holdReply(current.conversationId, { kind, decision: current.asked.id }, text)),
            later: () => act(current, () => setAsideQuestion(current.conversationId, current.asked.id)),
            restore: () => restore(current),
          }} />
        </aside>
      )}
    </div>
  );
}
