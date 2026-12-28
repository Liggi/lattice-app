import { afterEach, expect, it, vi } from 'vitest';
import { DatabaseProvider } from '../../src/services/infrastructure/database-provider';
import { noteRequest, sessionTopic } from '../../src/services/sessions/session-topic';

afterEach(() => { vi.restoreAllMocks(); });

it('reads an unnamed session once per message, however often the list is fetched', () => {
  const sent = ['Hi!'];
  const all = vi.fn(() => sent.map((text) => ({ data: JSON.stringify({ text }), timestamp: 1 })));
  vi.spyOn(DatabaseProvider, 'getInstance').mockReturnValue({ getDb: () => ({ prepare: () => ({ all }) }) } as unknown as DatabaseProvider);
  const list = () => [1, 2, 3].map(() => sessionTopic('conv-topic', 'Hi!'));

  expect(list()).toEqual([null, null, null]);
  expect(all).toHaveBeenCalledTimes(1);

  sent.push('https://example.com/a');
  noteRequest('conv-topic');
  expect(list()[2]).toMatch(/^Link to example\.com/);
  expect(all).toHaveBeenCalledTimes(2);

  sent.push('Plan the garden');
  noteRequest('conv-topic');
  expect(list()).toEqual(['Plan the garden', 'Plan the garden', 'Plan the garden']);
  noteRequest('conv-topic');
  list();
  expect(all).toHaveBeenCalledTimes(3);
});
