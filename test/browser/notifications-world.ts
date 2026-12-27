/**
 * A made-up day for the notifications: projects that wait on the user in
 * every way the tray draws, and others whose trouble is their agents' own.
 * Everything goes through Lattice's own routes, on a private server.
 */
import type { Lattice } from './lattice';

type Call = Lattice['call'];
const PROOF = (paper: string, ink: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420"><rect width="300" height="420" fill="${paper}"/><path d="M0 300Q80 240 150 290T300 260V420H0Z" fill="${ink}"/><text x="24" y="60" font-family="Georgia" font-size="25" fill="${ink}">A century of rail</text></svg>`)}`;

export interface World {
  /** By project name, the conversation a row opens. */
  ids: Record<string, string>;
}

export async function seedNotifications(call: Call, folder: string): Promise<World> {
  const ids: Record<string, string> = {};
  // Created archived, as every session a check makes is; brought back inside this private server only, so its sidebar has them.
  const create = async (name: string, body: object = {}): Promise<string> => {
    const { conversationId } = await call<{ conversationId: string }>('/api/conv/create', { provider: 'claude', workingDirectory: folder, archived: true, coordinator: true, message: `Let’s carry on with ${name}.`, ...body });
    await call(`/api/test/describe/${conversationId}`, { name });
    await call(`/api/conv/${conversationId}/update`, { archived: false }, 'PUT');
    ids[name] = conversationId;
    return conversationId;
  };
  const say = (id: string, text: string) => call(`/api/test/act/${id}`, { say: text, end: true });
  const ask = async (id: string, body: object, words = 'I’ve put a question to you.') => {
    await call(`/api/harness/${id}/decisions`, { options: [], ...body });
    await say(id, words);
  };
  const job = (id: string, label: string, done: number, total: number) =>
    call(`/api/conv/${id}/jobs`, { label, total, managed: true }).then(() => call(`/api/conv/${id}/jobs/update`, { label, done, total }));

  // Quiet: a loose session, a failed job its agent was told of, and a worker that keeps failing under an open project.
  await say(await create('Move the map key', { coordinator: false }), 'The key is in the bottom corner now, clear of the lighthouse.');
  const notes = await create('Darkroom notes');
  await say(notes, 'I’m rescanning the negatives that failed.');
  await job(notes, 'Scan the winter negatives', 31, 48);
  await call(`/api/conv/${notes}/jobs/finish`, { label: 'Scan the winter negatives', exitCode: 1, done: 31 });
  const worker = await create('Match the contact sheets', { coordinator: false, pickedUpFrom: notes, task: 'Match the contact sheets' });
  await say(worker, 'Starting on the first sheet.');
  await call(`/api/test/event/${worker}`, { type: 'retry:circuit-open', data: { reason: 'The scanner folder is not mounted', failures: 3 } });

  // Nothing waits on it.
  const garden = await create('Garden studio');
  await ask(garden, {
    question: 'Would you like a north arrow on the plan?', title: 'North arrow', optional: true, requestKind: 'decision', context: ['The plan reads fine without one, and two visitors asked which way the glasshouse faces.'],
    options: [{ label: 'Add one', consequence: 'A small arrow goes beside the scale bar' }, { label: 'Leave it', consequence: 'The plan stays as it is' }],
  });

  // Three runs failed and Lattice stopped retrying: its row and chat say so, and nothing else does.
  const tides = await create('Tide almanac');
  await say(tides, 'Reading the harbour tables.');
  for (let time = 0; time < 3; time++) await call(`/api/test/event/${tides}`, { type: 'run:error', data: { message: 'The tide service refused the saved password' } });
  await call(`/api/test/event/${tides}`, { type: 'retry:circuit-open', data: { reason: 'The tide service refused the saved password three times', failures: 3 } });

  // Something to look at before answering.
  const museum = await create('Museum catalogue');
  await job(museum, 'Render the spreads at print resolution', 54, 96);
  await job(museum, 'Check image rights against the loans register', 4, 13);
  await ask(museum, {
    question: 'Which cover works better with the longer exhibition title?', title: 'Check the cover proofs', requestKind: 'review', context: ['The title grew to two lines on Thursday, and both proofs use the printer’s own inks.'],
    options: [{ label: 'Cream', consequence: 'The cream cover goes to the printer' }, { label: 'Slate', consequence: 'The slate cover goes to the printer' }],
    artifact: { kind: 'image', label: 'Compare proofs', images: [{ src: PROOF('#efe6d2', '#31475a'), caption: 'Cream' }, { src: PROOF('#31475a', '#efe6d2'), caption: 'Slate' }] },
  });

  // As long as the questions agents really ask.
  const receipts = await create('Receipt scanner');
  await job(receipts, 'Check last winter’s receipts against the updated tax tables', 248, 350);
  await ask(receipts, {
    question: 'Should receipts with an unreadable date be kept out of the yearly totals until someone checks them?', requestKind: 'decision',
    context: [
      '41 of the 350 receipts from last winter have a date the scanner could not read, worth £612 in all.',
      'The shop name and the amount are clear on every one of them.',
      'The yearly totals are due to the accountant on Friday.',
    ],
    options: [
      { label: 'Keep them out', consequence: 'The totals go on Friday without the £612, and the 41 receipts wait in a list of their own', recommended: true },
      { label: 'Use the scan date', consequence: 'All 350 are counted, and the 41 may land in the wrong month' },
      { label: 'Hold the totals', consequence: 'Nothing goes to the accountant until the 41 are checked by hand' },
    ],
  });

  // Only the user can.
  const festival = await create('Festival programme');
  await ask(festival, {
    question: 'Can you reconnect the ticket office account?', title: 'Reconnect the ticket office', requestKind: 'access',
    context: ['The import stopped when the account’s password changed. I can carry on from the last booking once you have signed in.'],
    options: [{ label: 'Signed in, carry on', consequence: 'The import picks up from the last booking' }, { label: 'Use last year’s export', consequence: 'Bookings since the spring are left out of the programme' }],
  });

  // The agent carried on with what it could, so the question is well up the chat.
  for (let page = 1; page <= 6; page++) {
    await call(`/api/harness/${festival}/send`, { input: `Here are the notes for page ${page}.` });
    await say(festival, `Page ${page} is laid out. The stage times match the running order, and the captions are in.\n\nThe ticket prices on it wait for the import.`);
  }

  // A question with nothing more to say about it.
  const railway = await create('Railway archive');
  await job(railway, 'Match negatives to station names', 358, 520);
  await job(railway, 'Restore contrast on the original glass plates from the west platform', 19, 62);
  await say(railway, 'All 520 scans have a station name. Undated photos would go at the end of a timeline.');
  await call(`/api/test/ask/${railway}`, { question: 'Sort the scans by station or by date?', options: ['By station', 'By date'] });

  // Where the user is working, with nothing running and nothing to answer.
  const map = await create('Coast path pocket map');
  for (let day = 1; day <= 9; day++) {
    await say(map, `Sheet ${day} is drawn as far as the ${['harbour', 'lighthouse', 'chapel', 'quarry', 'ferry steps', 'old railway', 'dunes', 'mill', 'north beach'][day - 1]}. The footpath signs match the ground, and the names follow the county register.\n\nI’ll check the next stretch against the tide tables before I draw it.`);
    await call(`/api/harness/${map}/send`, { input: day < 9 ? 'Good, carry on to the next sheet.' : 'Can you check the map against the winter ferry timetable before we send it to print?' });
  }
  await say(map, 'The last boat back from the island now leaves at **16:40**. The map still says 17:15.\n\nI’ll check the other two crossings, then update the key and the walking times on the back.');

  const minutes: Record<string, number> = { 'Move the map key': 143, 'Match the contact sheets': 64, 'Darkroom notes': 61, 'Garden studio': 1450, 'Tide almanac': 34, 'Museum catalogue': 18, 'Receipt scanner': 11, 'Festival programme': 6, 'Railway archive': 3 };
  for (const [name, back] of Object.entries(minutes)) await call(`/api/test/backdate/${ids[name]}`, { minutes: back });
  return { ids };
}
