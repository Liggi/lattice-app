// @vitest-environment happy-dom

/** A card's context lines show their markdown web links as links, and nothing else as one. */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { contextSegments } from '../../src/web/chat/components/Inbox/inbox-view.js';
import { ContextBlock } from '../../src/web/chat/components/Inbox/InboxActions.js';

afterEach(cleanup);

describe('contextSegments', () => {
  it('leaves plain text as one piece', () => {
    expect(contextSegments('The kit rules leave these open (for now).')).toEqual([{ text: 'The kit rules leave these open (for now).' }]);
  });

  it('splits out several links in one line', () => {
    expect(contextSegments('See [PR 4092](https://github.com/o/r/pull/4092) and [the thread](http://example.com/t?a=1&b=2).')).toEqual([
      { text: 'See ' },
      { text: 'PR 4092', href: 'https://github.com/o/r/pull/4092' },
      { text: ' and ' },
      { text: 'the thread', href: 'http://example.com/t?a=1&b=2' },
      { text: '.' },
    ]);
  });

  it('keeps only the label of a link that is not http or https', () => {
    expect(contextSegments('[run](javascript:alert) [file](file:///etc/passwd) [rel](/x)')).toEqual([
      { text: 'run' }, { text: ' ' }, { text: 'file' }, { text: ' ' }, { text: 'rel' },
    ]);
  });
});

describe('ContextBlock', () => {
  it('renders links that open in a new tab, and escapes the text around them', () => {
    render(<ContextBlock bullets={['The [screenshots](https://example.slack.com/archives/C1/p2?thread_ts=1.2) show <b>it</b> & more', '[bad](javascript:alert) stays text']} />);
    const link = screen.getByRole('link', { name: 'screenshots' });
    expect(link.getAttribute('href')).toBe('https://example.slack.com/archives/C1/p2?thread_ts=1.2');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    const list = screen.getByTestId('inbox-context');
    expect(list.querySelector('b')).toBeNull();
    expect(list.textContent).toContain('show <b>it</b> & more');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(list.textContent).toContain('bad stays text');
  });

  it('renders links in the fallback paragraph too', () => {
    render(<ContextBlock fallback="Read [the doc](https://example.com/doc)." />);
    expect(screen.getByRole('link', { name: 'the doc' }).getAttribute('href')).toBe('https://example.com/doc');
  });
});
