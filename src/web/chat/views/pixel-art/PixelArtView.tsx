/**
 * Pixel Art: the project as a harbour or a base on the Moon, where its agents
 * are people at work. Everything particular to it is here and in
 * `components/Visualiser`: the words said over somebody's head, answering from
 * the letter, what came since the user's message, and the picture itself.
 */
import { type JSX, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { useClassic } from '../../components/Visualiser/Scenes/classic';
import { warm } from '../../components/Visualiser/Scenes/painter';
import type { World } from '../../components/Visualiser/Scenes/scene';
import { isPack } from '../../components/Visualiser/Packs/pack';
import { PackContext } from '../../components/Visualiser/Packs/here';
import SceneView from '../../components/Visualiser/Scenes/SceneView';
import { usePlace } from '../../components/Visualiser/Scenes/use-place';
import { useExchange } from '../../components/Visualiser/Talk/exchange';
import type { SendQuickReply } from '../../components/Visualiser/Talk/QuickReplies';
import type { LetterReply } from '../../components/Visualiser/Talk/Reply';
import type { ProjectModel } from '../../project/model';
import { heardPlace } from '../../project/places';
import { useReplyBox } from '../../project/reply-box';
import type { ProjectViewProps } from '../registry';

/** What has happened since the user last wrote, over a project's scene. */
const Since = lazy(() => import('../../components/Visualiser/Since/Since'));

export function prepare(variant: string, project: ProjectModel): void {
  if (isPack(variant as World)) { warm({ world: variant as World, phone: window.innerWidth < 640 }); return; }
  const place = project.place ?? heardPlace(project.id) ?? project.listed?.place ?? project.place;
  if (place !== undefined) warm({ world: variant as World, phone: window.innerWidth < 640, place: place ?? undefined });
}

export default function PixelArtView({ project, variant, shown, onFail }: ProjectViewProps): JSX.Element | null {
  const world = variant as World;
  const { id, go, actions, isProject } = project;
  // The conversation is had with whoever it is with, in the picture, unless that is left to the transcript.
  const talks = !useClassic() && shown;
  // Neither the land nor the giant of a project's own place is drawn in a world that has its own.
  const own = usePlace(id, project.place, project.listed), place = isPack(world) ? null : own;
  const question = project.questions.at(-1) ?? null;

  const { exchange, follow } = useExchange({ on: talks, opened: project.begun, newest: project.newest, items: project.items, pending: project.unsent, events: project.events, error: project.error });
  const reply: LetterReply | undefined = exchange?.open && !question && !project.readOnly ? { session: id, above: project.replyBox.above, editor: project.replyBox.editor, over: isPack(world) } : undefined;
  const talking = exchange?.open ?? false;
  const quickReplying = useRef(false);
  const sendQuickReply: SendQuickReply = (text, to) => {
    if (quickReplying.current) return;
    quickReplying.current = true;
    const sent = actions.send(text, { answers: to });
    follow(text, sent);
    void sent.then(() => { quickReplying.current = false; });
  };

  const hasSince = talks && isProject;
  const [sinceOpen, setSinceOpen] = useState(false);
  // One of the two at a time. It keeps its place for when it is opened again.
  useEffect(() => { if (talking) setSinceOpen(false); }, [talking]);

  // Its card is answered over the scene, once the conversation is loaded back to it.
  const setTalk = exchange?.setOpen;
  const openQuestion = useCallback(async () => {
    if (!setTalk || !question) return;
    await go.loadBackTo(question.seq);
    setTalk(true, 'question');
  }, [setTalk, question, go]);
  // Opened some other way, the words over the scene still need the question they would otherwise leave out.
  const from = project.events[0]?.seq;
  const missing = talking && question && from !== undefined && question.seq < from ? question.seq : null;
  useEffect(() => { if (missing !== null) void go.loadBackTo(missing); }, [missing, go]);

  // There a question's own card answers it, so the reply box is for talking about it. A question with nothing
  // to choose is answered by typing, and one that holds the turn has to be before anything goes on.
  const discusses = talks && question && question.asked.options.length > 0 && !question.asked.holdsTurn ? question.asked.id : null;
  useReplyBox(project, !shown ? null : !talks ? { jobs: 'folded' } : {
    placeholder: discusses ? 'Ask without deciding' : talking && isPack(world) ? `Reply to ${project.people?.[id]?.name ?? project.agent}` : undefined,
    discusses,
    hides: { question: talking || (hasSince && sinceOpen), unsent: talking, error: Boolean(exchange?.refused) },
    // What has happened since the user's message says how they are doing too.
    jobs: hasSince && !talking ? 'hidden' : 'folded',
    send: (text, transmit) => {
      const sent = transmit(text);
      // With more of the letter still below, whoever is reading it stays where they are.
      if (text.trim()) follow(text, sent, reply && document.querySelector(".talk[data-phase='voice'] .talk-list[data-more]") !== null);
      return sent;
    },
    openQuestion: () => void openQuestion(),
  });

  if (!shown) return null;
  return (
    <PackContext value={isPack(world) ? world : null}>
      {hasSince && (
        <ErrorBoundary name="Since" fallback={null} onError={() => setSinceOpen(false)}>
          <Suspense fallback={null}>
            <Since
              conversationId={id}
              world={world}
              home={place}
              briefs={project.people}
              events={project.events}
              ready={project.ready}
              workers={project.workers}
              record={project.record}
              questions={project.questions}
              question={question?.asked.question ?? null}
              newest={project.newest}
              settled={project.settled}
              onQuestion={() => void openQuestion()}
              onOpenWorker={go.worker}
              jobs={project.jobs}
              jobsBeside={project.panel?.open ?? false}
              onOpenJob={go.job}
              talking={talking}
              open={sinceOpen}
              onOpen={setSinceOpen}
            />
          </Suspense>
        </ErrorBoundary>
      )}
      <SceneView
        world={world}
        conversationId={id}
        place={place}
        character={project.character}
        briefs={project.people}
        name={project.agent}
        leads={isProject}
        ready={project.ready && (project.place !== undefined || !isProject)}
        known={project.known || !isProject}
        lost={project.lost}
        running={project.running}
        events={project.events}
        note={project.record?.now ?? null}
        pending={project.waitingFor}
        onQuestion={question ? () => void go.question(question.asked.id) : project.toolQuestion ? go.transcript : null}
        workers={project.workers}
        owed={project.record?.attention.filter(({ kind }) => kind === 'report').length ?? 0}
        references={project.references}
        onOpenWorker={(worker, open) => go.worker(worker, open && 'transcript')}
        onOpenJob={go.job}
        onShowPanel={project.panel && !project.panel.open ? project.panel.toggle : undefined}
        onFail={onFail}
        exchange={exchange && reply ? { ...exchange, reply, quickReply: project.connected ? sendQuickReply : undefined } : exchange}
        onOpenChat={go.transcript}
        onMakeProject={actions.makeProject}
      />
    </PackContext>
  );
}
