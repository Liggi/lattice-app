/**
 * What Home is until there is something on the map: one question, asked by
 * whoever will do the work (FirstOpening), or, with no agent signed in, which one
 * to sign in to. NewSessionView starts the session; this is only how it looks the first time.
 */
import { OpenerIcon } from '../Notifications/NotificationsProvider';
import { type JSX, type ReactNode, useCallback, useState } from 'react';
import { PanelLeft } from 'lucide-react';
import { INSTALL_DOCS, type ProviderSignIn, type ProviderSignInStatus, type SignInProvider } from '../../hooks/useProviderSignIn';
import { ModelMark } from '../Composer/ModelMark';
import { LandscapeCanvas } from '../Landscape/LandscapeCanvas';
import { useHomeScene } from '../Landscape/home-scene';
import { FIRST_QUESTION, IF_UNSURE } from '@/constants/first-question';
import { ASIDE, BIG, BIG_QUIET, Heading } from './first-run-ui';
import { FirstOpening } from './FirstOpening';
import { useFirstWorld } from './first-world';
import { FirstRunSignIn } from './FirstRunSignIn';
import './home.css';

const AGENTS = [
  { provider: 'claude', name: 'Claude Code', mark: 'claude' },
  { provider: 'codex', name: 'Codex', mark: 'openai' },
  { provider: 'antigravity', name: 'Antigravity', mark: 'antigravity' },
] as const;
const NOTHING_YET = { totals: { projects: 0, sessions: 0, jobs: 0, inbox: 0 }, departed: null, lit: [] };

/** Whether a first message to it could get anywhere. */
export const canStart = (state: ProviderSignIn | undefined): boolean => state === undefined || state === 'signed-in' || state === 'checking';

/** The installed ones as buttons and the rest as links under them, or, with none installed, how to get one. */
function ChooseAgent({ signIn, onSignIn, onOpenSettings }: { signIn: ProviderSignInStatus; onSignIn: (provider: SignInProvider) => void; onOpenSettings: () => void }): JSX.Element {
  const ready = AGENTS.filter(({ provider }) => signIn[provider] === 'signed-out');
  const rest = AGENTS.filter(({ provider }) => signIn[provider] !== 'signed-out');
  const none = rest.every(({ provider }) => signIn[provider] === 'not-installed') && ready.length === 0;
  const install = (provider: SignInProvider): { href: string; target: string; rel: string } => ({ href: INSTALL_DOCS[provider], target: '_blank', rel: 'noreferrer' });
  return (
    <>
      <Heading
        title={none ? 'Lattice needs an agent to run' : 'Which agent do you use?'}
        about={none ? 'Install one of these, sign in to it, and come back' : 'Lattice runs on the account you already have, on this computer'}
      />
      <div className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-3">
        {ready.map(({ provider, name, mark }, n) => (
          <button key={provider} type="button" data-testid={`first-${provider}`} onClick={() => onSignIn(provider)} className={n === 0 ? BIG : BIG_QUIET}><ModelMark kind={mark} size={20} />Continue with {name}</button>
        ))}
        {none && AGENTS.map(({ provider, name, mark }) => (
          <a key={provider} data-testid={`first-${provider}`} {...install(provider)} className={BIG_QUIET}><ModelMark kind={mark} size={20} />Install {name}</a>
        ))}
        {!none && rest.length > 0 && (
          <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
            {rest.map(({ provider, name }) => (signIn[provider] === 'not-installed'
              ? <a key={provider} data-testid={`first-${provider}`} {...install(provider)} className={ASIDE}>Install {name}</a>
              : <button key={provider} type="button" data-testid={`first-${provider}`} onClick={onOpenSettings} className={ASIDE}>{name} isn&apos;t working</button>))}
          </div>
        )}
      </div>
    </>
  );
}

export function FirstRun({ signIn, looking, signingIn, sending, composer, sidebarOpen, onToggleSidebar, onSignIn, onSignedIn, onOpenSettings }: {
  signIn: ProviderSignInStatus | undefined;
  /** Still finding out which agents are here. */
  looking: boolean;
  signingIn: SignInProvider | null;
  /** Their first message, while it is being sent. */
  sending: string | null;
  composer: ReactNode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSignIn: (provider: SignInProvider | null) => void;
  onSignedIn: (provider: SignInProvider) => void;
  onOpenSettings: () => void;
}): JSX.Element {
  const scene = useHomeScene();
  const states = signIn ? AGENTS.map(({ provider }) => signIn[provider]) : [];
  const waiting = looking || (states.includes('checking') && !states.includes('signed-in'));
  const world = useFirstWorld(), [undrawn, setUndrawn] = useState(false);
  const fail = useCallback((error: unknown) => { console.error('[FirstOpening] stopped:', error); setUndrawn(true); }, []);
  /** Null once there is somebody to ask what they would like done. */
  const before = (): JSX.Element | null => {
    if (signingIn && signIn?.[signingIn] === 'signed-out') return <FirstRunSignIn key={signingIn} provider={signingIn} onSignedIn={onSignedIn} onBack={() => onSignIn(null)} />;
    if (waiting) return <p role="status" className="text-center text-[15px] text-[#fff4dc] [text-shadow:0_1px_10px_#060811,0_0_3px_#060811]">Looking for your agents</p>;
    if (signIn && (signingIn ? !canStart(signIn[signingIn]) : !states.some(canStart))) return <ChooseAgent signIn={signIn} onSignIn={onSignIn} onOpenSettings={onOpenSettings} />;
    return null;
  };
  const step = before(), camp = step === null && world !== null && !undrawn;
  return (
    <main className={`relative h-full min-w-0 flex-1 ${sidebarOpen ? 'invisible md:visible' : ''}`} data-testid="first-run">
      {camp ? <FirstOpening world={world} sending={sending} composer={composer} onFail={fail} /> : (
        <>
          <div className="home-frame" aria-hidden>
            <div className="home-pan">
              <div className="home-land" data-scene={scene}><LandscapeCanvas key={scene} scene={scene} home={NOTHING_YET} className="absolute inset-0" /></div>
            </div>
          </div>
          <div className="absolute inset-0 overflow-y-auto">
            <div className="mx-auto flex min-h-full w-full max-w-[744px] flex-col justify-center px-4 py-16">
              {step ?? (
                <>
                  <Heading title={FIRST_QUESTION} about={IF_UNSURE} />
                  <div className="rounded-[10px] shadow-[0_24px_80px_rgba(0,0,0,0.55)]">{composer}</div>
                </>
              )}
            </div>
          </div>
        </>
      )}
      {!sidebarOpen && (
        <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="home-chip home-corner absolute left-3 top-3 z-20">
          <OpenerIcon><PanelLeft size={18} /></OpenerIcon>
        </button>
      )}
    </main>
  );
}
