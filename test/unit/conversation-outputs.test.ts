import { describe, expect, it } from 'vitest';
import { outputsFromEvents } from '../../src/services/sessions/conversation-outputs';
import { mergeOutputs } from '../../src/services/sessions/project-outputs-index';
import type { RawEvent } from '../../src/session-history/types';

function content(seq: number, messageId: string, text: string): RawEvent {
  return { seq, type: 'content', data: { messageId, blocks: [{ type: 'text', text }] } } as unknown as RawEvent;
}
function reported(seq: number, text: string): RawEvent {
  return { seq, type: 'worker:reported', data: { worker: 'conv-w', text } } as unknown as RawEvent;
}

describe('outputsFromEvents', () => {
  it('rejoins streamed text per message and reads images and pull requests newest first', () => {
    // Newest first, as the log is read.
    const events = [
      content(9, 'm3', 'Opened https://github.com/o/r/pull/12'),
      reported(7, 'Done: ![after](/tmp/after.png) and [PR #11 Fix thing](https://github.com/o/r/pull/11)'),
      content(5, 'm1', 'png)'),
      content(4, 'm1', '![before](/tmp/before.'),
    ];
    const outputs = outputsFromEvents(events);
    // What the reply showed you comes ahead of a worker's report.
    expect(outputs.images.map((image) => image.path)).toEqual(['/tmp/before.png', '/tmp/after.png']);
    expect(outputs.links.map((link) => `${link.label}:${link.title ?? ''}`)).toEqual(['#12:', '#11:Fix thing']);
  });

  it('names each image by the message id the chat renders, with the seq its message starts at', () => {
    const outputs = outputsFromEvents([
      reported(7, '![after](/tmp/after.png)'),
      content(5, 'm1', 'png)'),
      content(4, 'm1', '![before](/tmp/before.'),
    ]);
    expect(outputs.images.map(({ path, messageId, seq, source, worker }) => ({ path, messageId, seq, source, worker }))).toEqual([
      { path: '/tmp/before.png', messageId: 'h-m1', seq: 4, source: 'reply', worker: undefined },
      { path: '/tmp/after.png', messageId: 'h-7', seq: 7, source: 'report', worker: 'conv-w' },
    ]);
  });

  it('keeps the shelf to four, says there is more, and lists every image when asked for all', () => {
    const events = Array.from({ length: 6 }, (_, i) => content(10 - i, `m${i}`, `![${i}](/tmp/${i}.png)`));
    const shelf = outputsFromEvents(events);
    expect(shelf.images).toHaveLength(4);
    expect(shelf.more).toBe(true);
    expect(outputsFromEvents(events, undefined, { mode: 'all' }).images).toHaveLength(6);
  });

  it('keeps the whole gallery a listed image was shown in, with its notes', () => {
    const gallery = JSON.stringify({ images: [{ path: '/tmp/x.png', caption: 'Before' }, { path: '/tmp/y.png', caption: 'After', notes: ['Moved'] }] });
    const outputs = outputsFromEvents([content(1, 'm1', `Intro ![lead](/tmp/w.png)\n\`\`\`lattice-gallery\n${gallery}\n\`\`\``)]);
    expect(outputs.galleries?.['h-m1']?.images.map((image) => image.path)).toEqual(['/tmp/w.png', '/tmp/x.png', '/tmp/y.png']);
    expect(outputs.galleries?.['h-m1']?.images[2]?.notes).toEqual([{ text: 'Moved' }]);
  });

  it('stops at the scan limit', () => {
    const events = [content(3, 'a', 'nothing'), content(2, 'b', 'nothing'), content(1, 'c', 'https://github.com/o/r/pull/1')];
    expect(outputsFromEvents(events, 2).links).toEqual([]);
  });
});

describe('stepper outputs', () => {
  it('takes one image from a stepper, since its steps are views of one figure', () => {
    const steps = JSON.stringify({ mode: 'stepper', size: [10, 10], images: ['a', 'b', 'c', 'd'].map((n) => ({ path: `/tmp/${n}.png`, label: n })) });
    const gallery = JSON.stringify({ images: [{ path: '/tmp/x.png' }, { path: '/tmp/y.png' }] });
    const outputs = outputsFromEvents([
      content(2, 'm2', `\`\`\`lattice-gallery\n${steps}\n\`\`\``),
      content(1, 'm1', `\`\`\`lattice-gallery\n${gallery}\n\`\`\``),
    ]);
    expect(outputs.images.map((image) => image.path)).toEqual(['/tmp/a.png', '/tmp/x.png', '/tmp/y.png']);
  });
});

describe('mergeOutputs', () => {
  it('puts what was just streamed first and keeps each list unique and within its limit', () => {
    const image = (path: string) => ({ path, caption: '', messageId: 'm', source: 'reply' as const });
    const link = (n: number) => ({ href: `https://github.com/o/r/pull/${n}`, label: `#${n}`, kind: 'pr' as const });
    const merged = mergeOutputs(
      { images: [image('/a.png')], links: [link(9)] },
      { images: [image('/a.png'), image('/b.png'), image('/c.png'), image('/d.png'), image('/e.png')], links: [link(9), link(8)] },
    );
    expect(merged?.images.map((i) => i.path)).toEqual(['/a.png', '/b.png', '/c.png', '/d.png']);
    expect(merged?.links.map((l) => l.label)).toEqual(['#9', '#8']);
  });
});
