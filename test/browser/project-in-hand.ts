/** One private, archived project, used unchanged by each presentation. */
import type { Page } from '@playwright/test';
import type { Lattice } from './lattice';
import { encodeLocalJobId } from '../../src/types/jobs';

export const boardQuestion = 'Should the map take walkers inland at high tide?';
export const boardJob = 'Check safe crossing times';
export const boardResult = 'The Sunday map now shows the last ferry at 16:40.';

export async function boardProject(lattice: Lattice, page: Page) {
  const project = await lattice.createProject({ name: 'Coast path pocket map', workers: 0, archived: true });
  const { coordinator, folder, act, setLine } = project;
  const { call } = lattice;
  const note = async (body: object): Promise<number> =>
    (await call<{ seq: number }>(`/api/conv/${coordinator}/project/note`, body)).seq;
  const work = async (name: string, task: string, activity?: string) => {
    const thread = await note({ kind: 'open', name, text: task });
    const { conversationId: worker } = await call<{ conversationId: string }>('/api/conv/create', {
      provider: 'claude', archived: true, workingDirectory: folder, pickedUpFrom: coordinator, message: task, task, thread,
    });
    project.workers.push(worker);
    if (activity) await setLine(worker, activity);
    return { thread, worker };
  };
  const start = async (session: string, label: string, total?: number, done?: number, stage?: string) => {
    const url = `/api/conv/${session}/jobs`;
    await call(url, { label, total, managed: true });
    await call(`${url}/update`, { label, done, stage });
    return {
      id: encodeLocalJobId(session, label),
      update: (done: number) => call(`${url}/update`, { label, done }),
      finish: (exitCode = 0) => call(`${url}/finish`, { label, done: exitCode === 0 ? total : done, exitCode }),
    };
  };
  const ask = async (body: object) => {
    const { id } = await call<{ id: string }>(`/api/harness/${coordinator}/decisions`, { requestKind: 'decision', ...body });
    await act(coordinator, { end: true });
    return id;
  };

  await project.send(coordinator, 'Please check the Sunday route before we send the map to print. Can people make the last boat back?');
  const ferry = await work('Last ferry', 'Check the winter timetable and correct the Sunday crossing');
  await act(ferry.worker, { say: 'The harbour office lists the last ferry at 16:40. The draft still has the summer departure at 17:15.', end: true });
  await act(coordinator, { say: 'The last boat leaves earlier in winter. I’d put the winter time on the map.', end: true });
  const answered = await ask({
    title: 'Sunday sailing', thread: ferry.thread, question: 'Which ferry time should we print for Sundays?',
    context: ['Winter sailings end at 16:40. The summer service runs until 17:15.'],
    options: [{ label: 'Use 16:40', consequence: 'The Sunday route will work all year' }, { label: 'Show both', consequence: 'Add a seasonal key beside the pier' }],
  });
  // The first decision was already answered, on the real Classic card.
  await page.goto(`/c/${coordinator}`);
  const response = page.waitForResponse((res) => res.url().endsWith(`/decisions/${answered}/answer`));
  await page.getByTestId('message-list').getByRole('button', { name: /Use 16:40/ }).click();
  if (!(await response).ok()) throw new Error('Could not choose the winter sailing');
  await page.goto('about:blank');
  await project.send(ferry.worker, 'Please make that change on the Sunday map.');
  await act(ferry.worker, { say: `[${ferry.thread}] Changed the last ferry to 16:40 on both sides of the map. I checked the paper proof against the ticket office copy.`, end: true });
  await act(coordinator, { say: `${boardResult} That leaves a little less room for the walk.`, end: true });
  await note({ kind: 'close', ref: ferry.thread, text: boardResult });

  const key = await work('Map key', 'Fit the map key on a single fold');
  await act(key.worker, { say: 'The folded map now opens straight to the key. The first proof had the scale cut in half by a crease.', end: true });
  await note({ kind: 'close', ref: key.thread, text: 'The key and scale fit on one fold.' });
  const tides = await work('Tide tables', 'Check the crossing at Black Rock against the harbour tide tables', 'Checking Sundays through March');
  const job = await start(tides.worker, boardJob, 48, 31);
  const proofs = await work('Print proofs', 'Make a print copy and a version people can read on their phones', 'Laying out the winter edition');
  await start(proofs.worker, 'Render the map sheets', 24, 8);
  await start(proofs.worker, 'Check small print on the folded map', undefined, undefined, 'Reading the back cover');
  const walk = await work('Walking routes', 'Trace the cliff path and check each detour against the council’s new list of footpath closures', 'Comparing the two paths by the mill');
  await act(walk.worker, { say: 'The road behind the mill is open even when the tide cuts off the beach. I’m checking the footbridge.' });
  const choice = await note({ kind: 'open', name: 'High tide route', text: 'Pick a route past Black Rock at high tide' });
  const decision = await ask({
    title: 'High tide route', question: boardQuestion, thread: choice,
    context: ['The beach path floods twice a day. The lane behind the mill adds 20 minutes.', 'Both routes meet again at the old lifeboat station. The detour still leaves a margin before the last ferry.'],
    options: [
      { label: 'Mark the detour', recommended: true, consequence: 'Draw the inland route beside the beach path' },
      { label: 'Show the tide times', consequence: 'Keep one route and mark the hours when the beach is open' },
    ],
  });
  await note({ kind: 'update', ref: choice, owner: { kind: 'user' }, waitingOn: { kind: 'decision', text: 'the high tide route' } });
  return { project, decision, answered, job, tides, proofs, walk, ferry, key };
}
