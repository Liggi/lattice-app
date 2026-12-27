/**
 * The first thing on a new install: somebody at their camp, asking what the user
 * would like done, over the box to answer in. It is drawn by what draws the
 * conversation the answer starts, so that goes on in the same place, with the same person.
 */
import { type CSSProperties, type JSX, type ReactNode, useEffect, useMemo, useState } from 'react';
import { FIRST_QUESTION, IF_UNSURE } from '@/constants/first-question';
import { ownPlace, placeFor } from '@/utils/project-places';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import type { ChatMessage } from '../../types';
import { ComposerDock } from '../Composer/ComposerDock';
import type { World } from '../Visualiser/Scenes/scene';
import type SceneView from '../Visualiser/Scenes/SceneView';
import type { Exchange } from '../Visualiser/Talk/exchange';
import type { Line } from '../../project/said';
import { VIEWS } from '../../views/registry';
import { fetchView } from '../../views/use-view';
import './first-opening.css';

/** What the server gives the first conversation there is. */
const PLACE = ownPlace(placeFor([]));
const nothing = (): void => {};

let fetched: typeof SceneView | null = null;
/** The whole view comes first, stylesheet and all, so that the conversation opens straight in it. */
const fetchScene = async (): Promise<typeof SceneView> => {
  await fetchView('pixel-art', VIEWS['pixel-art'].load);
  return (fetched = (await import('../Visualiser/Scenes/SceneView')).default);
};

const said = (id: string, by: Line['by'], content: string): Line => {
  const message: ChatMessage = { id, messageId: id, type: by === 'you' ? 'user' : 'assistant', content, timestamp: new Date().toISOString() };
  return { id, by, message, ...(by === 'you' && { waits: { why: null } }) };
};

/** A phone's keyboard covers the page rather than making it shorter. While it is up, this is the part that can be seen. */
function useClearOfKeyboard(): CSSProperties | undefined {
  const { height, offsetTop, layoutHeight } = useVisualViewport();
  // A page that is zoomed into is seen only in part as well.
  return layoutHeight - height > 1 && (window.visualViewport?.scale ?? 1) === 1 ? { top: offsetTop, height } : undefined;
}

export function FirstOpening({ world, sending, composer, onFail }: {
  world: World;
  /** Their answer, on its way. */
  sending: string | null;
  composer: ReactNode;
  /** The picture can't be drawn here. */
  onFail: (error: unknown) => void;
}): JSX.Element {
  const [View, setView] = useState(() => fetched);
  useEffect(() => {
    let left = false;
    fetchScene().then((view) => { if (!left) setView(() => view); }, (error: unknown) => { if (!left) onFail(error); });
    return () => { left = true; };
  }, [onFail]);
  const clear = useClearOfKeyboard();
  const exchange = useMemo((): Exchange => ({
    lines: [said('question', 'them', `${FIRST_QUESTION}\n\n${IF_UNSURE}`), ...(sending ? [said('answer', 'you', sending)] : [])],
    quiet: false, outgoing: [], refused: null, open: true, setOpen: nothing, at: null, newest: 0, met: true, setMet: nothing,
  }), [sending]);
  return (
    <div className="first-opening lattice-chat-column" data-testid="first-opening" data-keyboard={clear !== undefined || undefined} style={clear}>
      <h1 className="sr-only">{FIRST_QUESTION}</h1>
      {View && (
        <View
          world={world} conversationId="" place={PLACE} character={undefined} briefs={undefined} name="Your assistant" leads={false}
          ready known lost={null} running={false} events={[]} note={null} pending={null} onQuestion={null} workers={[]} owed={0} references={{}}
          onOpenWorker={nothing} onOpenJob={nothing} onFail={onFail} exchange={exchange} onOpenChat={nothing} onMakeProject={() => Promise.resolve(null)}
        />
      )}
      <div className="lattice-chat-footer z-10 flex w-full flex-shrink-0 flex-col items-center pt-3" style={{ paddingBottom: 'calc(var(--app-composer-dock-bottom-gap) + var(--app-safe-area-bottom))' }}>
        <div data-composer-box="true" className="w-full max-w-3xl px-4"><ComposerDock held={null}>{composer}</ComposerDock></div>
      </div>
    </div>
  );
}
