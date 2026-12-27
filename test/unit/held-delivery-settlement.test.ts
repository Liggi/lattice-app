/**
 * What counts as the model having read a steered message: a record in
 * Claude's transcript carrying the delivery's id, or a user message carrying
 * the sent text. Its queue entry does not — that is the record a message
 * killed in the queue leaves behind. In Codex's history it is the user message
 * saved with the delivery's id.
 */

import { describe, expect, it } from 'vitest';
import { codexHistoryHasDelivery, leftInQueue, transcriptHasDelivery } from '../../src/services/sessions/held-delivery-settlement.js';

const sent = '[From the server: This message arrived while this session was compacting its context; it is from Alex.]\noh one small one';
const ID = '2cc4cb9e-3f4f-40ee-b79e-d99af865940b';

describe('settling a held delivery from the transcript', () => {
  it('does not count a queue entry the process died holding', () => {
    const lines = [
      JSON.stringify({ type: 'queue-operation', operation: 'enqueue', commandUuid: ID, content: sent }),
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'something else' } }),
    ];
    expect(transcriptHasDelivery(lines, ID, sent)).toBe(false);
  });

  it('counts a user message carrying the text, as a string or a text block', () => {
    expect(transcriptHasDelivery([JSON.stringify({ type: 'user', message: { role: 'user', content: sent } })], ID, sent)).toBe(true);
    expect(transcriptHasDelivery([
      JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'image' }, { type: 'text', text: sent }] } }),
    ], ID, sent)).toBe(true);
  });

  // Lines as Claude 2.1.353 saves them. Releasing either would send it again, and run the command twice.
  it('counts a command it ran, saved as what the command expanded to', () => {
    expect(transcriptHasDelivery([
      JSON.stringify({ type: 'user', uuid: ID, message: { role: 'user', content: '<command-message>review</command-message>\n<command-name>/review</command-name>' } }),
    ], ID, `${sent}\n/review`)).toBe(true);
  });

  it('counts a message taken into the turn that was running', () => {
    expect(transcriptHasDelivery([
      JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', prompt: sent, source_uuid: ID } }),
    ], ID, sent)).toBe(true);
  });

  it('goes by the id Codex saved the message with, not by the id appearing somewhere', () => {
    const item = (client_id: string | null) => JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', client_id, content: [] } } });
    const quoted = JSON.stringify({ type: 'response_item', payload: { type: 'function_call_output', output: item('delivery-1') } });
    expect(codexHistoryHasDelivery([item(null), item('delivery-1')], 'delivery-1')).toBe(true);
    expect(codexHistoryHasDelivery([item('delivery-2'), quoted, '{"delivery-1'], 'delivery-1')).toBe(false);
  });

  // Killed in the queue, a message leaves the entry and nothing after it.
  it.each([
    ['queued and never taken', ['enqueue'], true],
    ['taken', ['enqueue', 'dequeue'], false],
    ['taken, then another queued', ['enqueue', 'dequeue', 'enqueue'], false],
    ['one of two taken', ['enqueue', 'enqueue', 'remove'], false],
    ['nothing queued', [], false],
  ])('knows what Claude was still holding: %s', (_what, operations, left) => {
    const sentAt = Date.parse('2026-12-24T12:00:00Z');
    const at = (seconds: number, operation: string) =>
      JSON.stringify({ type: 'queue-operation', operation, timestamp: new Date(sentAt + seconds * 1000).toISOString() });
    const earlier = [at(-20, 'enqueue'), at(-10, 'dequeue')];
    expect(leftInQueue([...earlier, ...operations.map((operation, i) => at(i + 1, operation))], sentAt)).toBe(left);
  });
});
