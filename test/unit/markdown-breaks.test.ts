// @vitest-environment happy-dom

/**
 * Slack-style "•" lines drafted under single newlines stay on their own lines
 * in a rendered reply and in a copied selection of it.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { remarkChatBreaks } from '../../src/web/chat/utils/markdown-breaks.js';
import { selectionToClipboard } from '../../src/web/chat/utils/selection-clipboard.js';

const render = (md: string): string =>
  renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkChatBreaks] }, md));

describe('remarkChatBreaks', () => {
  it('renders repeated and nested breaks in table headers and cells', () => {
    const html = render('| A<br>B |\n| --- |\n| **C**<br/><br />*D<BR>E* |');
    expect(html).toContain('<th>A<br/>\nB</th>');
    expect(html).toContain('<td><strong>C</strong><br/>\n<br/>\n<em>D<br/>\nE</em></td>');
  });

  it('leaves code, escaped tags, attributes and HTML outside tables literal', () => {
    const html = render('a<br>b\n\n| Example |\n| --- |\n| `<br>` &lt;br&gt; <br id="x"> <script> |');
    expect(html).toContain('<p>a&lt;br&gt;b</p>');
    expect(html).toContain('<code>&lt;br&gt;</code> &lt;br&gt; &lt;br id=&quot;x&quot;&gt; &lt;script&gt;');
  });

  it('breaks before each bullet line and leaves other soft breaks and code alone', () => {
    expect(render('Draft:\n• First with **bold**.\n• Second.')).toBe('<p>Draft:<br/>\n• First with <strong>bold</strong>.<br/>\n• Second.</p>');
    expect(render('One line\nwraps on.')).toBe('<p>One line\nwraps on.</p>');
    expect(render('```\na\n• b\n```')).toBe('<pre><code>a\n• b\n</code></pre>');
  });

  it('copies the bullets one per line', () => {
    document.body.innerHTML = `<div id="list">${render('Intro.\n\n• First.\n• Second `x`.\n\nAfter.')}</div>`;
    const root = document.getElementById('list')!;
    const range = document.createRange();
    range.selectNodeContents(root);
    expect(selectionToClipboard(range, root).text).toBe('Intro.\n\n• First.\n• Second `x`.\n\nAfter.');
  });
});
