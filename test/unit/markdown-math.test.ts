// @vitest-environment happy-dom

/**
 * LaTeX math rendering across Lattice markdown surfaces: display & inline
 * delimiters, currency and shell-variable safety, code isolation, streaming
 * resilience, and clipboard round-tripping.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { mathRehypePlugins, remarkMathSafe } from '../../src/web/chat/utils/markdown-math.js';
import { selectionToClipboard } from '../../src/web/chat/utils/selection-clipboard.js';
import { remarkSlackBullets } from '../../src/web/chat/utils/slack-bullets.js';

const render = (md: string): string =>
  renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      {
        remarkPlugins: [remarkGfm, remarkMathSafe, remarkSlackBullets],
        rehypePlugins: mathRehypePlugins,
      },
      md,
    ),
  );

describe('remarkMathSafe + KaTeX rendering', () => {
  it('renders the DPO inline and single-line display equations without mangling underscores', () => {
    const md = [
      'Vanilla DPO takes a prompt and two replies — **chosen** ($y_w$) and **rejected** ($y_l$) — and pushes the model to widen the gap:',
      '',
      '$$\\text{margin} = \\beta \\Big[\\underbrace{\\log \\frac{\\pi_\\theta(y_w)}{\\pi_\\text{ref}(y_w)}}_{\\text{chosen shift vs base}} - \\underbrace{\\log \\frac{\\pi_\\theta(y_l)}{\\pi_\\text{ref}(y_l)}}_{\\text{rejected shift vs base}}\\Big]$$',
    ].join('\n');

    const html = render(md);
    expect(html).toContain('class="katex-display"');
    expect(html).toContain('class="katex"');
    expect(html).not.toContain('<em>');
    expect(html).not.toContain('katex-error');
    expect(html).toContain('chosen shift vs base');
    expect(html).toContain('rejected shift vs base');
    expect(html).toContain('<annotation encoding="application/x-tex">y_w</annotation>');
    expect(html).toContain('<annotation encoding="application/x-tex">y_l</annotation>');
  });

  it('supports multiline $$, paragraph-interrupting $$, \\[...\\], \\(...\\), and fenced ```math', () => {
    expect(render('$$\nE = mc^2\n$$')).toContain('class="katex-display"');
    expect(render('Intro line:\n$$a^2 + b^2 = c^2$$')).toContain('class="katex-display"');
    expect(render('\\[\n\\sum_{i=1}^n i = \\frac{n(n+1)}{2}\n\\]')).toContain('class="katex-display"');
    expect(render('\\[E = mc^2\\]')).toContain('class="katex-display"');
    expect(render('Inline \\(\\alpha + \\beta\\) works.')).toContain('class="katex"');
    expect(render('Inline \\[x^2\\] works.')).toContain('class="katex"');
    expect(render('Inline $$x^2$$ works.')).toContain('class="katex"');
    expect(render('```math\n\\int_0^1 x\\,dx = \\frac{1}{2}\n```')).toContain('class="katex-display"');
  });

  it('works inside blockquotes, lists, tables, and bold text', () => {
    const bq = render('> $$\n> a + b\n> $$');
    expect(bq).toContain('<blockquote>');
    expect(bq).toContain('class="katex-display"');

    const list = render('- Item with $x_i$\n- Another with **$\\beta$**');
    expect(list).toContain('<li>');
    expect(list).toContain('class="katex"');

    const table = render('| Metric | Formula |\n| --- | --- |\n| Margin | $y_w - y_l$ |');
    expect(table).toContain('<table>');
    expect(table).toContain('class="katex"');
  });

  it('leaves currency amounts and shell variables untouched', () => {
    const cases = [
      'Costs $50.',
      'Between $50 and $100 per month.',
      'Price range $5-$10 or $5–$10 or $10/$20.',
      'Pricing is $0.50/M input and $2.00/M output.',
      'Spend is $1,000 today and $2,000 tomorrow.',
      'Cost is $50 ($100 total).',
      'Use $HOME and $PATH here.',
      'Set $LATTICE_JOB_EVENTS or $LATTICE_CONFIG_DIR.',
      'Check ($HOME) and ($PATH).',
      'Escaped \\$50 and \\$x$ stay literal.',
    ];
    for (const md of cases) {
      const html = render(md);
      expect(html, `unexpected katex for: ${md}`).not.toContain('katex');
    }
  });

  it('renders math cleanly even when currency or shell vars appear earlier in the same paragraph', () => {
    const html1 = render('With a $50 budget, the margin is $y_w - y_l$.');
    expect(html1).toContain('$50 budget');
    expect(html1).toContain('<annotation encoding="application/x-tex">y_w - y_l</annotation>');

    const html2 = render('Cost is $50 ($y_w$) total.');
    expect(html2).toContain('$50 (');
    expect(html2).toContain('<annotation encoding="application/x-tex">y_w</annotation>');

    const html3 = render('Price $10–$20 and formula $x_1 + x_2$.');
    expect(html3).toContain('$10–$20');
    expect(html3).toContain('<annotation encoding="application/x-tex">x_1 + x_2</annotation>');

    const html4 = render('Set $HOME and $PATH for $n$th run.');
    expect(html4).toContain('$HOME and $PATH');
    expect(html4).toContain('<annotation encoding="application/x-tex">n</annotation>');
  });

  it('handles escaped characters inside math and trailing LaTeX newlines', () => {
    expect(render('$x + \\$5$')).toContain('<annotation encoding="application/x-tex">x + \\$5</annotation>');
    expect(render('$$\\begin{aligned}a &= 1 \\\\ b &= 2\\\\\\end{aligned}$$')).toContain('class="katex-display"');
    expect(render('$$a \\\\$$')).toContain('class="katex-display"');
    expect(render('\\[a \\\\\\]')).toContain('class="katex-display"');
    expect(render('\\(a \\\\\\)')).toContain('class="katex"');
  });

  it('never parses math inside inline code or fenced code blocks', () => {
    expect(render('Use `$y_w$` in code.')).not.toContain('katex');
    expect(render('```tex\n$$E = mc^2$$\n```')).not.toContain('katex');
    expect(render('```\n$x + y$\n```')).not.toContain('katex');
  });

  it('handles unclosed streaming math and invalid closed LaTeX without crashing', () => {
    const streamingBlock = render('$$\\text{margin} = \\beta \\frac{1}{');
    expect(streamingBlock).not.toContain('katex-error');
    expect(streamingBlock).toContain('margin');

    const streamingInline = render('Start $y_w + ');
    expect(streamingInline).not.toContain('katex-error');

    const invalidClosed = render('$\\notarealcommand{x}$');
    expect(invalidClosed).toContain('color:#a8a29e');
    expect(invalidClosed).not.toContain('#cc0000');
  });

  it('falls back cleanly for multiple inline $$ on one line, lone escapes, and empty delimiters', () => {
    const pair = render('$$a$$ and $$b$$');
    expect(pair).not.toContain('katex-display');
    expect(pair).toContain('<annotation encoding="application/x-tex">a</annotation>');
    expect(pair).toContain('<annotation encoding="application/x-tex">b</annotation>');

    const multilineInterrupt = render('Before:\n$$\nE = mc^2\n$$\nAfter.');
    expect(multilineInterrupt).toContain('<p>Before:</p>');
    expect(multilineInterrupt).toContain('class="katex-display"');
    expect(multilineInterrupt).toContain('<p>After.</p>');

    expect(render('Use \\[ to start a bracket.')).toBe('<p>Use [ to start a bracket.</p>');
    expect(render('Empty $$$$ stays text.')).not.toContain('katex');
  });

  it('copies rendered inline and display math back as clean LaTeX in clipboard', () => {
    const html = render('Chosen ($y_w$) and rejected ($y_l$).\n\n$$\\text{margin} = \\beta(r_w - r_l)$$');
    document.body.innerHTML = `<div id="math-copy">${html}</div>`;
    const root = document.getElementById('math-copy')!;
    const range = document.createRange();
    range.selectNodeContents(root);
    const clip = selectionToClipboard(range, root);
    expect(clip.text).toBe('Chosen ($y_w$) and rejected ($y_l$).\n\n$$\\text{margin} = \\beta(r_w - r_l)$$');
    expect(clip.html).toContain('Chosen ($y_w$) and rejected ($y_l$).');
    expect(clip.html).toContain('<p>$$\\text{margin} = \\beta(r_w - r_l)$$</p>');
  });
});
