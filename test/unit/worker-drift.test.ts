import { describe, expect, it } from 'vitest';
import { activitySinceReport, describeDrift, inputStarters, type WorkerLogRow } from '../../src/services/sessions/worker-drift';
import { CONTEXT_RESTORE_END, CONTEXT_RESTORE_PREFIX, SERVER_NOTE_END, SERVER_NOTE_PREFIX, type WorkerState } from '../../src/types/worker-events';
import { userName } from '../../src/services/user-profile';

/**
 * 2026-09-27: a courier session delivered a worker the key it had reported
 * waiting on. The worker worked for twenty minutes; its coordinator, told
 * nothing, said it was idle. The coordinator is now shown who started the
 * worker since its report.
 */
const COORD = 'conv-coord';
const USER = `${userName()}, typing into it directly`;
const composeNote = (text: string): string => `${SERVER_NOTE_PREFIX} ${text}]\n${SERVER_NOTE_END}\n`;
const input = (seq: number, text: string): WorkerLogRow => ({ seq, timestamp: seq * 1000, type: 'input:sent', text });
const output = (seq: number): WorkerLogRow => ({ seq, timestamp: seq * 1000, type: 'content' });
const end = (seq: number): WorkerLogRow => ({ seq, timestamp: seq * 1000, type: 'turn:end' });

describe('a worker started by someone else since its report', () => {
  it('names the sender from the prefix the server writes', () => {
    expect(inputStarters('[From an unidentified sender (a `session send` with no --from) · 11:53]\nkey')).toEqual([expect.stringMatching(/^an unidentified sender/)]);
    expect(inputStarters('[From conv-other · 11:53]\nhi')).toEqual(['conv-other']);
    expect(inputStarters(`[From conv-other, relaying ${userName()}'s decision · 11:53]\ngo`)).toEqual(['conv-other']);
    expect(inputStarters('[From the server · 11:31]\nyour report says')).toEqual(['a server note']);
    expect(inputStarters('carry on with the bot')).toEqual([USER]);
    expect(inputStarters('/cost')).toEqual([USER]);
    expect(inputStarters('/compact', 'command')).toEqual([]);
    expect(inputStarters('/loop check the build', 'scheduled_wakeup')).toEqual(['a wakeup it had scheduled']);
  });

  /**
   * 2026-12-24: read again, 307 of the 1,451 workers described to coordinators
   * come out differently, most of them because the first line of an input is
   * the server's whenever it was delivered mid-turn or after a compaction.
   */
  it('reads the sender past the notes the server put in front', () => {
    const note = composeNote('One message, delivered into the turn you are running rather than held until it ends.');
    const restored = `${CONTEXT_RESTORE_PREFIX} Your context was just compacted.]\n\nPicked up from ${COORD}\n\n${CONTEXT_RESTORE_END}\n`;
    for (const front of [note, restored, restored + note]) {
      expect(inputStarters(`${front}[From conv-other · 11:53]\nhi`)).toEqual(['conv-other']);
      expect(inputStarters(`${front}please look again`)).toEqual([USER]);
      expect(inputStarters(`${front}[From the server · 11:31]\nyour report says`)).toEqual(['a server note']);
      // The coordinator's own message is not news to it, nor is what the worker does with it.
      expect(activitySinceReport([input(10, `${front}[From ${COORD} · 1]\ngo on`), output(11)], COORD)).toBeNull();
    }
  });

  it('names everyone in a batch, and nobody a single message only quotes', () => {
    const two = `[From ${COORD} · 1]\ngo on\n\n[From ${userName()} · 2]\nand this`;
    const batch = composeNote('2 unread items, oldest first.') + two;
    expect(inputStarters(batch)).toEqual([COORD, USER]);
    expect(activitySinceReport([input(10, batch), output(11)], COORD)?.starters).toEqual([USER]);
    expect(inputStarters(two)).toEqual([COORD]);
  });

  it('does not take a compaction for a background task', () => {
    const compact: WorkerLogRow = { ...input(10, '/compact'), source: 'command' };
    expect(activitySinceReport([compact, output(11), end(12)], COORD)).toBeNull();
    expect(activitySinceReport([compact, end(12), output(13)], COORD)?.starters).toEqual(['a background task or Monitor']);
  });

  it('is running while its turn has not ended', () => {
    const activity = activitySinceReport([input(10, '[From an unidentified sender · 11:53]\nkey'), output(11), output(12)], COORD);
    expect(activity).toEqual({ starters: ['an unidentified sender (a `session send` with no --from)'], turnSeq: 10, firstAt: 10_000, running: true });
  });

  it('is between turns once the turn ends', () => {
    expect(activitySinceReport([input(10, '[From conv-other · 1]\nx'), output(11), end(12)], COORD)?.running).toBe(false);
  });

  it('says nothing when only the coordinator restarted it', () => {
    expect(activitySinceReport([input(10, `[From ${COORD} · 1]\ngo on`), output(11)], COORD)).toBeNull();
  });

  it('counts output with no input before it as a Monitor or background task', () => {
    const activity = activitySinceReport([output(10), output(11)], COORD);
    expect(activity?.starters).toEqual(['a background task or Monitor']);
    expect(activity?.turnSeq).toBe(10);
  });

  it('moves turnSeq to the latest turn, so a new one is shown again', () => {
    const activity = activitySinceReport([input(10, '[From conv-a · 1]\nx'), end(11), input(20, '[From conv-b · 2]\ny'), output(21)], COORD);
    expect(activity).toMatchObject({ starters: ['conv-a', 'conv-b'], turnSeq: 20, firstAt: 10_000, running: true });
  });

  it('says what the last report claimed next to what is true now', () => {
    const state: WorkerState = {
      worker: 'conv-w', provider: 'claude', model: null, task: 'Build the forecasting bot', thread: 213,
      startedAt: 0, phase: 'reported', question: null, since: 5_000, waitingOn: 'the Metaculus token', workedSinceReport: true,
    };
    const line = describeDrift(state, { starters: ['conv-other'], turnSeq: 10, firstAt: 10_000, running: true });
    expect(line).toMatch(/^- conv-w \(Build the forecasting bot\): working now, since .+, on input from conv-other, not you, with no report since\. Its last report to you \(.+\) said it was waiting on the Metaculus token\.$/);
  });
});
