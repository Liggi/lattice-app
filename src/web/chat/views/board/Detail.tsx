import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX, type ReactNode } from 'react';
import { ChevronRight, MessageSquareText, X } from 'lucide-react';
import type { DecisionAskedData } from '@/types/decisions';
import { ContextBlock, MetricsBlock } from '../../components/Inbox/InboxActions';
import type { ProjectModel } from '../../project/model';
import type { useReadable } from '../../project/readable';
import { lineKey, type Line } from '../../project/history';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import { useSight } from './use-updates';
import type { Change } from './work';

function Drawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  // On a phone it stands on the keyboard, so that what is written can be read and sent.
  const { height, offsetTop, layoutHeight } = useVisualViewport();
  const room = { '--room': `${height}px`, '--keyboard': `${Math.max(0, layoutHeight - height - offsetTop)}px` } as CSSProperties;
  useLayoutEffect(() => {
    const it = ref.current!;
    it.showModal();
    return () => it.close();
  }, []);
  return <dialog className="board-sheet" style={room} ref={ref} aria-label={title} onCancel={close} onClick={(event) => {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX < box.left || event.clientY < box.top || event.clientX > box.right || event.clientY > box.bottom) close();
  }}>
    <header><strong>{title}</strong><button type="button" aria-label="Close" onClick={close}><X size={19} /></button></header>
    {children}
  </dialog>;
}

interface Draft { selected: string | null; writing: boolean; words: string }
/** An answer that hasn't been sent, by its question, for coming back to until a reload. */
const drafts = new Map<string, Draft>();

/** A choice on this board can be reconsidered up to the point of sending. The server checks the decision id again. */
export function Decide({ asked, project, close }: { asked: DecisionAskedData; project: ProjectModel; close: () => void }): JSX.Element {
  const kept = drafts.get(asked.id);
  const [selected, select] = useState(kept?.selected ?? null);
  const [writing, write] = useState(kept?.writing ?? !asked.options.length);
  const [draft, edit] = useState(kept?.words ?? '');
  useEffect(() => { drafts.set(asked.id, { selected, writing, words: draft }); }, [asked.id, selected, writing, draft]);
  const body = useRef<HTMLDivElement>(null), { height } = useVisualViewport();
  // The whole of what will be sent, its consequence too, over the Send button.
  useLayoutEffect(() => {
    body.current?.querySelector(writing ? 'textarea' : 'label:has(:checked)')?.scrollIntoView({ block: 'nearest' });
  }, [selected, writing, height]);
  const [sending, send] = useState(false);
  const [error, fail] = useState<string>();
  const pending = useRef(false);
  const text = writing ? draft.trim() : selected;
  async function submit(): Promise<void> {
    if (!text || pending.current) return;
    pending.current = true;
    send(true);
    fail(undefined);
    try {
      await project.actions.answerQuestion(asked.id, text);
      drafts.delete(asked.id);
      close();
    } catch (e) {
      pending.current = false;
      send(false);
      fail(e instanceof Error ? e.message : 'Couldn’t send your answer');
    }
  }
  return <Drawer title={asked.title || 'Decision'} close={close}>
    <div className="board-sheet-body" ref={body}>
      <h2>{asked.question}</h2>
      {asked.change && <p>{asked.change}</p>}
      {asked.detail && <p>{asked.detail}</p>}
      <ContextBlock bullets={asked.context} />
      <MetricsBlock metrics={asked.metrics} />
      <fieldset disabled={sending}>
        <legend className="sr-only">Choose an answer</legend>
        {asked.options.map(({ label, consequence, recommended }) =>
          <label key={label}>
            <input type="radio" name={asked.id} aria-label={label} checked={selected === label && !writing}
              onChange={() => { select(label); write(false); }} />
            <span><strong>{label}</strong>{recommended && <em>Recommended</em>}<span>{consequence}</span></span>
          </label>)}
        {asked.options.length > 0 && <label>
          <input type="radio" name={asked.id} checked={writing} onChange={() => write(true)} /><span>Write my own answer</span>
        </label>}
        {writing && <textarea rows={3} value={draft} aria-label="Your answer" placeholder="Your answer" onChange={(e) => edit(e.target.value)} />}
      </fieldset>
      <ContextBlock bullets={[...(asked.recommendation ? [asked.recommendation] : []), ...(asked.evidence ?? []), ...(asked.ifUnanswered ? [asked.ifUnanswered] : [])]} />
    </div>
    {error && <span role="alert">{error}</span>}
    <footer>
      <button type="button" disabled={sending} onClick={() => { close(); void project.go.question(asked.id); }}><MessageSquareText size={17} />In transcript</button>
      <button type="button" onClick={() => void submit()} disabled={!text || sending} title={!text ? 'Choose or write an answer first' : undefined}>
        {sending ? 'Sending…' : 'Send answer'}
      </button>
    </footer>
  </Drawer>;
}

export function Reports({ change, go, words, isNew, see, close }: { change: Change; go: ProjectModel['go']; words: ReturnType<typeof useReadable>; isNew: (line: Line) => boolean; see: (lines: readonly Line[]) => void; close: () => void }): JSX.Element {
  const rows = change.answer ? [...change.reports, change.answer].sort((a, b) => a.entry.seq - b.entry.seq) : change.reports;
  const body = useRef<HTMLDivElement>(null);
  useSight(body, rows.map(({ line }) => line), see);
  return <Drawer title={words.of(change.title || 'Updates')} close={close}>
    <div className="board-sheet-body" ref={body}>
      {rows.map(({ line, entry }) => <button className="board-event" key={lineKey(line)} type="button" data-line={lineKey(line)}
        onClick={() => { close(); void go.message({ messageId: entry.id, seq: entry.seq }); }}>
        <span><strong>{line.kind === 'answer' ? 'Your answer' : 'Report'}{isNew(line) && <span className="board-new">New</span>}</strong>
          {words.line(line).replace(/^\[\d+\]\s+/, '')}</span>
        <ChevronRight size={16} />
      </button>)}
    </div>
  </Drawer>;
}
