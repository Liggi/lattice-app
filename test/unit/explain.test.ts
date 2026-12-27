import { beforeEach, describe, expect, it, vi } from 'vitest';
import { concealOpenExplainReasoning, explainStatus, foldExplains, nextFlags, nextMarks, shownMark, splitSentences, type ExplainAskedData } from '../../src/types/explain.js';
import { placeDecisionsAtTurnEnd } from '../../src/types/decisions.js';

const log: { seq: number; type: string; data: unknown }[] = [];
const askJev = vi.fn();
const toAgent = vi.fn((_item: { text: string }) => 'in-1');

vi.mock('../../src/harness/setup.js', () => ({ getHarnessSessionManager: () => ({}) }));
vi.mock('../../src/harness/harness-custom-events.js', () => ({
  appendCustomHarnessEvent: (_manager: unknown, _sessionId: string, type: string, data: unknown) => {
    const event = { seq: log.length + 1, type, data };
    log.push(event);
    return event;
  },
}));
vi.mock('../../src/session-history/repository.js', () => ({
  getEvents: (_sessionId: string, opts: { types?: string[] } = {}) => log.filter((event) => !opts.types || opts.types.includes(event.type)),
}));
vi.mock('../../src/services/infrastructure/typesafe-client.js', () => ({
  askJev: (...args: unknown[]) => askJev(...args),
  isTypeSafeConfigured: () => true,
  TypeSafeUnavailableError: class extends Error {},
}));
vi.mock('../../src/services/sessions/session-inbox.js', () => ({ enqueueInboxItem: (item: { text: string }) => toAgent(item) }));
vi.mock('../../src/services/sessions/immediate-delivery.js', () => ({ handOverNow: async () => {} }));

const { checkExplain, finishExplain, EXPLAIN_JEV_MODEL } = await import('../../src/services/sessions/explain-back.js');

const ASKED: ExplainAskedData = {
  id: 'e1',
  prompt: 'Explain why the Earth has seasons.',
  ideas: [
    { id: 'tilt', label: 'The cause', statement: 'The axis is tilted.', hint: 'Does the Earth spin upright?' },
    { id: 'days', label: 'Days are longer', statement: 'Summer days are longer.', hint: 'What happens to day length?' },
  ],
  misconceptions: [{ id: 'm1', idea: 'tilt', statement: 'Seasons come from distance to the sun.', nudge: 'Why is it winter in Sydney?' }],
};

describe('nextMarks', () => {
  it('reads Jev\'s score as missing, partly there or got it', () => {
    expect(nextMarks(null, { tilt: { score: 1.5, confidence: 0.9 }, days: { score: 0.8, confidence: 0.9 } })).toEqual({ tilt: 'met', days: 'part' });
  });

  it('takes a mark away only when Jev is sure, so marks do not flicker while the user types', () => {
    const before = { tilt: 'met', days: 'met' } as const;
    expect(nextMarks(before, { tilt: { score: 0.2, confidence: 0.1 }, days: { score: 0.2, confidence: 0.8 } })).toEqual({ tilt: 'met', days: 'none' });
  });

  it('keeps a mark while the score sits just under its line', () => {
    expect(nextMarks({ tilt: 'met', days: 'part' }, { tilt: { score: 1.3, confidence: 0.9 }, days: { score: 0.65, confidence: 0.9 } })).toEqual({ tilt: 'met', days: 'part' });
    expect(nextMarks({ tilt: 'met' }, { tilt: { score: 1.1, confidence: 0.9 } })).toEqual({ tilt: 'part' });
    expect(nextMarks({ tilt: 'none' }, { tilt: { score: 1.3, confidence: 0.9 } })).toEqual({ tilt: 'part' });
  });

  it('raises a mark however unsure Jev is', () => {
    expect(nextMarks({ tilt: 'none' }, { tilt: { score: 1.6, confidence: 0.05 } })).toEqual({ tilt: 'met' });
  });
});

describe('nextFlags', () => {
  it('flags at 0.65, clears at 0.35 and holds in between', () => {
    const on = nextFlags([], [{ id: 'm1', p: 0.7, sentence: 'It is closer.' }]);
    expect(on).toEqual([{ id: 'm1', sentence: 'It is closer.' }]);
    expect(nextFlags(on, [{ id: 'm1', p: 0.5, sentence: null }])).toEqual(on);
    expect(nextFlags([], [{ id: 'm1', p: 0.5, sentence: null }])).toEqual([]);
    expect(nextFlags(on, [{ id: 'm1', p: 0.3, sentence: null }])).toEqual([]);
  });
});

describe('what the card shows', () => {
  it('turns the idea a flagged misconception undoes to Revisit, and says so in the status', () => {
    const marks = { tilt: 'met', days: 'met' } as const;
    const flags = [{ id: 'm1', sentence: null }];
    expect(shownMark(ASKED, marks, flags, 'tilt')).toBe('revisit');
    expect(shownMark(ASKED, marks, flags, 'days')).toBe('met');
    expect(explainStatus(ASKED, marks, flags)).toBe('revisit');
    expect(explainStatus(ASKED, marks, [])).toBe('demonstrated');
    expect(explainStatus(ASKED, { tilt: 'part', days: 'none' }, [])).toBe('add-more');
  });

  it('splits sentences where Jev is asked to point at one', () => {
    expect(splitSentences('It tilts. Days are longer!  So it is warmer?')).toEqual(['It tilts.', 'Days are longer!', 'So it is warmer?']);
    expect(splitSentences('it tilts\n\nso days are longer\nand warmer')).toEqual(['it tilts', 'so days are longer', 'and warmer']);
  });
});

describe('foldExplains', () => {
  it('keeps the latest check, each hint once, and the finish', () => {
    const check = (text: string) => ({ type: 'explain:checked', data: { id: 'e1', text, marks: {}, flags: [], status: 'keep-going' } });
    const state = foldExplains([
      { type: 'explain:asked', data: ASKED },
      check('It tilts'),
      { type: 'explain:hint', data: { id: 'e1', idea: 'days' } },
      { type: 'explain:hint', data: { id: 'e1', idea: 'days' } },
      check('It tilts and days are longer'),
      { type: 'explain:finished', data: { id: 'e1', passed: true, text: 'It tilts and days are longer', inboxId: 'in-1' } },
    ]).get('e1');
    expect(state?.last?.text).toBe('It tilts and days are longer');
    expect(state?.hints).toEqual(['days']);
    expect(state?.finished?.passed).toBe(true);
  });
});

describe('finishing', () => {
  /** What Jev says of each draft: the two ideas' scores, the misconception's probability, and how sure it is of the scores. */
  const jev: Record<string, { tilt: number; days: number; closer?: number; confidence?: number }> = {
    'It tilts and days are longer.': { tilt: 1.9, days: 1.9 },
    'It tilts and days are maybe a bit different.': { tilt: 1.9, days: 1.28 },
    'It tilts and that is it.': { tilt: 1.9, days: 0.5, confidence: 0.24 },
    'The axis leans, so there is more daylight.': { tilt: 1.7, days: 1.45 },
    'We are closer to the sun. Days are longer.': { tilt: 1.5, days: 1.9, closer: 0.9 },
    'It tilts, not that we are closer. Days are longer.': { tilt: 1.9, days: 1.9, closer: 0.5 },
    'It tilts.': { tilt: 1.9, days: 0.1 },
    'It sort of tilts.': { tilt: 1.3, days: 0.1 },
  };
  const finish = async (text: string) => {
    await finishExplain('conv-1', 'e1', text);
    return { card: foldExplains(log).get('e1')!.finished!, line: toAgent.mock.lastCall![0].text };
  };

  beforeEach(() => {
    log.length = 0;
    log.push({ seq: 1, type: 'explain:asked', data: ASKED });
    toAgent.mockClear();
    askJev.mockReset();
    askJev.mockImplementation(async (state: { explanation: string }, _questions: unknown, { model }: { model: string }) => {
      const { tilt, days, closer = 0.02, confidence = 0.9 } = jev[state.explanation];
      return { model, ms: 1, answers: { 'idea:tilt': { score: tilt, confidence }, 'idea:days': { score: days, confidence }, 'mis:m1': { noul: closer }, 'where:m1': { choice: 's0' } } };
    });
  });

  it.each([
    ['a weakened edit that scores just under the pass mark', 'It tilts and days are maybe a bit different.', 'part', 'Days are longer: partly there'],
    ['an edit that drops an idea while Jev is unsure', 'It tilts and that is it.', 'none', 'Days are longer: missing'],
  ])('does not pass %s on the credit of an earlier draft', async (_name, edit, mark, line) => {
    expect((await checkExplain('conv-1', 'e1', 'It tilts and days are longer.')).status).toBe('demonstrated');
    expect(await checkExplain('conv-1', 'e1', edit)).toMatchObject({ status: 'add-more', marks: { tilt: 'met', days: mark } });
    const done = await finish(edit);
    expect(done.card).toMatchObject({ passed: false, marks: { tilt: 'met', days: mark } });
    expect(done.line).toContain('1 of 2 ideas got it');
    expect(done.line).toContain(line);
    expect(askJev).toHaveBeenCalledTimes(2);
  });

  it('keeps a mark steady while other ideas are still missing, and settles it on the finished text', async () => {
    await checkExplain('conv-1', 'e1', 'It tilts.');
    expect((await checkExplain('conv-1', 'e1', 'It sort of tilts.')).marks).toEqual({ tilt: 'met', days: 'none' });
    const done = await finish('It sort of tilts.');
    expect(done.card.marks).toEqual({ tilt: 'part', days: 'none' });
    expect(done.line).toContain('0 of 2 ideas got it');
  });

  it('passes a rewording, on the check already made', async () => {
    await checkExplain('conv-1', 'e1', 'It tilts and days are longer.');
    expect((await checkExplain('conv-1', 'e1', 'The axis leans, so there is more daylight.')).status).toBe('demonstrated');
    const done = await finish('The axis leans, so there is more daylight.');
    expect(done.card).toMatchObject({ passed: true, marks: { tilt: 'met', days: 'met' }, flags: [] });
    expect(done.line).toContain('understanding demonstrated');
    expect(askJev).toHaveBeenCalledTimes(2);
  });

  it('holds a stated misconception against the text that states it, and not once it is corrected', async () => {
    const wrong = await checkExplain('conv-1', 'e1', 'We are closer to the sun. Days are longer.');
    expect(wrong).toMatchObject({ status: 'revisit', flags: [{ id: 'm1', sentence: 'We are closer to the sun.' }] });
    expect(await checkExplain('conv-1', 'e1', 'It tilts, not that we are closer. Days are longer.')).toMatchObject({ status: 'demonstrated', flags: [] });
    const done = await finish('It tilts, not that we are closer. Days are longer.');
    expect(done.card).toMatchObject({ passed: true, flags: [] });
    expect(done.line).not.toContain('Still flagged');
  });

  it('judges the text sent, when it changed after the last check', async () => {
    expect((await checkExplain('conv-1', 'e1', 'It tilts and days are longer.')).status).toBe('demonstrated');
    const done = await finish('We are closer to the sun. Days are longer.');
    expect(done.card).toMatchObject({ passed: false, text: 'We are closer to the sun. Days are longer.' });
    expect(done.line).toContain('Still flagged: Seasons come from distance to the sun. In: "We are closer to the sun."');
  });

  it('gives an emptied card no marks from the draft that was deleted', async () => {
    await checkExplain('conv-1', 'e1', 'It tilts and days are longer.');
    const done = await finish('');
    expect(done.card).toMatchObject({ passed: false, marks: {} });
    expect(done.line).toContain('0 of 2 ideas got it');
  });

  it('checks again a draft last checked by another version of Jev', async () => {
    const text = 'It tilts and days are maybe a bit different.';
    log.push({ seq: 2, type: 'explain:checked', data: { id: 'e1', text, marks: { tilt: 'met', days: 'met' }, flags: [], status: 'demonstrated', scores: { tilt: { score: 1.9, confidence: 1 }, days: { score: 1.9, confidence: 1 } }, misconceptionP: { m1: 0 }, model: 'jev-1.13.0', ms: 1 } });
    expect((await finish(text)).card.passed).toBe(false);
    expect(askJev.mock.lastCall![2].model).toBe(EXPLAIN_JEV_MODEL);
  });

  it('sends a practice card on unmarked', async () => {
    log[0].data = { ...ASKED, practice: true };
    const { card, line } = await finish('It tilts and days are longer.');
    expect(card).toEqual({ id: 'e1', passed: false, text: 'It tilts and days are longer.', inboxId: 'in-1' });
    expect(line).toContain('Nothing marked it');
    expect(askJev).not.toHaveBeenCalled();
  });
});

describe('placing the card', () => {
  it('shows an explain-back below the message of the turn that asked it', () => {
    const events = [
      { type: 'explain:asked', seq: 1 },
      { type: 'content', seq: 2 },
      { type: 'turn:end', seq: 3 },
      { type: 'explain:checked', seq: 4 },
    ];
    expect(placeDecisionsAtTurnEnd(events).map((e) => e.seq)).toEqual([2, 3, 1, 4]);
  });
});

describe('concealOpenExplainReasoning', () => {
  const thinking = (seq: number) => ({ type: 'content', seq, data: { blocks: [{ type: 'thinking' }, { type: 'text' }] } });
  const events = [
    { type: 'input:sent', seq: 1, data: {} },
    thinking(2),
    { type: 'explain:asked', seq: 3, data: { id: 'e1' } },
    thinking(4),
    { type: 'turn:end', seq: 5, data: {} },
    { type: 'input:sent', seq: 6, data: {} },
    thinking(7),
  ];
  const kinds = (list: readonly { seq: number; data?: unknown }[]) => list.map((e) => (e.data as { blocks?: { type: string }[] }).blocks?.map((b) => b.type).join('+') ?? '');

  it('takes the reasoning out of the turn that posted an open card, and only that turn', () => {
    expect(kinds(concealOpenExplainReasoning(events))).toEqual(['', 'text', '', 'text', '', '', 'thinking+text']);
  });

  it('shows it again once the user finishes the card', () => {
    const done = [...events, { type: 'explain:finished', seq: 8, data: { id: 'e1' } }];
    expect(kinds(concealOpenExplainReasoning(done)).slice(0, 4)).toEqual(['', 'thinking+text', '', 'thinking+text']);
  });
});
