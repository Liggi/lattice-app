import { type JSX, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DecisionCard } from '@liggi/agent-ui-toolkit';
import { Composer } from '@/web/chat/components/Composer';
import { ComposerDock } from '@/web/chat/components/Composer/ComposerDock';
import { LazyCodeHighlight } from '@/web/chat/components/CodeHighlight';
import { AgentReactedBubble, ReactionsProvider } from '@/web/chat/components/MessageReactions/MessageReactions';
import { Activity, Inbox } from 'lucide-react';
import { InboxKindTile } from '@/web/chat/components/Inbox/InboxKindTile';
import type { InboxItem } from '@/types/inbox-feed';
import { NavIcon, navRingClass } from '../NavCount';

/**
 * /lab/carved: the carved-geometry surfaces with fixed content, for checking
 * them at any width without a live session. `?question=0` drops the held
 * question, `?working=1` runs the composer's sweep.
 */

const QUESTION = 'Stop the sub-sessions still running when their parent is archived, or leave them going and only hide them from the sidebar?';

const SHORT_FIRST_LINE = `import { store } from './session-store';

// Archiving a session takes its sub-sessions with it.
export async function archiveSession(id: string, opts: ArchiveOptions = {}): Promise<ArchiveResult> {
  const subs = await store.listSubSessions(id);
  return store.archive(id, { ...opts, took: subs.map((sub) => sub.id) });
}`;

const LONG_FIRST_LINE = `LATTICE_API_TARGET=http://127.0.0.1:3045 LATTICE_TOOLKIT_SRC="$PWD/packages/toolkit/src" npx vite --host 127.0.0.1 --port 5183 --strictPort
pnpm typecheck`;

const LONG_BLOCK = Array.from({ length: 20 }, (_, i) => `  step_${i + 1}: { run: "pnpm test:unit --shard ${i + 1}/20", retries: ${i % 3} }`).join('\n');

const MESSAGES: Array<{ id: string; text: string }> = [
  { id: 'lab-none', text: 'no reaction on this one, so its corner stays whole' },
  { id: 'lab-short', text: 'ok do it' },
  { id: 'lab-long', text: "can we make archiving a session take its sub-sessions with it? and unarchive should bring them back, but only the ones that went with it, not ones i'd already archived myself. also the count in the sidebar looked wrong after i did it yesterday, it said 14 and i'm fairly sure there were 18" },
  { id: 'lab-two', text: 'looks right to me, ship it when the tests pass and tell me what the restart interrupts' },
];

/** Only what a tile reads: the kind and how it is asked. */
const tileItem = (fields: Partial<InboxItem>): InboxItem => ({ kind: 'plugin', glyph: 'waiting', ...fields }) as InboxItem;

const TILES: Array<{ name: string; item: InboxItem; answered?: boolean }> = [
  { name: 'Go-ahead', item: tileItem({ requestKind: 'go-ahead' }) },
  { name: 'Decision', item: tileItem({ requestKind: 'decision' }) },
  { name: 'Review', item: tileItem({ requestKind: 'review' }) },
  { name: 'Access', item: tileItem({ requestKind: 'access' }) },
  { name: 'Information', item: tileItem({ requestKind: 'info' }) },
  { name: 'Failed run', item: tileItem({ kind: 'failed-run' }) },
  { name: 'Stalled', item: tileItem({}) },
  { name: 'Working', item: tileItem({ working: { since: 0 } }) },
  { name: 'Answered', item: tileItem({}), answered: true },
];

export function CarveLab(): JSX.Element {
  const [params] = useSearchParams();
  const question = params.get('question') !== '0';
  const working = params.get('working') === '1';
  const agentReactions = useMemo(() => new Map<string, readonly string[]>([
    ['lab-short', ['👀']],
    ['lab-long', ['✅']],
    ['lab-two', ['👀', '✅']],
  ]), []);

  return (
    <div className="h-full w-full overflow-y-auto bg-bg" data-testid="carve-lab">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div className="w-[220px] rounded-md bg-bg-2 p-2" data-testid="lab-nav">
            {[{ n: 3, wide: false, active: false }, { n: 12, wide: false, active: true }, { n: 140, wide: true, active: false }, { n: 0, wide: false, active: false }].map(({ n, active }, i) => (
              <div key={n} className={`flex items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm ${navRingClass(active)} ${active ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:bg-surface hover:text-fg'}`}>
                <span className="flex w-7 shrink-0 justify-center">
                  <NavIcon n={n} tone={i % 2 ? 'attention' : 'activity'}>
                    {i % 2 ? <Inbox size={16} className="text-[#d6d3d1]" /> : <Activity size={16} className="text-fg-3" />}
                  </NavIcon>
                </span>
                <span className="flex-1 text-left">{i % 2 ? 'Inbox' : 'Jobs'}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-3" data-testid="lab-tiles">
            {TILES.map((tile) => (
              <div key={tile.name} className="flex w-[72px] flex-col items-center gap-1.5 text-[12px] text-fg-2">
                <InboxKindTile item={tile.item} answered={tile.answered} />
                {tile.name}
              </div>
            ))}
          </div>
        </div>

        <ReactionsProvider sessionId="lab" agentReactions={agentReactions}>
          <div className="flex flex-col gap-2">
            {MESSAGES.map((message) => (
              <div key={message.id} className="flex w-full justify-end" data-testid="user-message">
                <div className="max-w-[85%] min-w-[100px]">
                  <AgentReactedBubble messageId={message.id} className="w-full">{message.text}</AgentReactedBubble>
                </div>
              </div>
            ))}
          </div>
        </ReactionsProvider>

        <div className="flex flex-col gap-3">
          {[['ts', SHORT_FIRST_LINE], ['bash', LONG_FIRST_LINE], ['yaml', LONG_BLOCK]].map(([language, code]) => (
            <LazyCodeHighlight key={language} code={code} language={language} className="rounded-md border border-line max-w-full box-border" />
          ))}
          <div className="rounded-lg border border-line bg-surface px-1">
            <LazyCodeHighlight code={SHORT_FIRST_LINE} language="tsx" outlined={false} className="rounded-lg overflow-hidden max-w-full box-border bg-transparent" />
          </div>
        </div>

        <DecisionCard
          questions={[
            { question: 'Should archiving a session also stop the sub-sessions that are still running?', header: 'Archive', multiSelect: false, options: [{ label: 'Stop them', description: 'They end with their parent' }, { label: 'Leave them running', description: 'They finish and report as usual' }] },
            { question: 'Anything the restart should wait for before it interrupts the three sessions that are mid-turn?', header: 'Restart', multiSelect: false, options: [] },
          ]}
          onAnswer={async () => {}}
        />

        <ComposerDock held={question ? { id: 'lab-question', question: QUESTION, onJump: () => {}, onDismiss: async () => {} } : null}>
          <Composer
            core={{ onSubmit: () => {}, placeholder: 'Reply' }}
            runtimeConfig={{ isSessionActive: working, isSessionConnected: true }}
          />
        </ComposerDock>
      </div>
    </div>
  );
}
