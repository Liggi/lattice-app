/**
 * The first message of a fix session: each annotation's note, where on the
 * screen it was pinned, and the paths of its two screenshots, so the agent
 * can look at the exact pixels before it opens any code.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Annotation, AnnotationImageVariant, AnnotationTarget } from '../../types/annotations.js';

const packageRoot = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\/$/, '');

/** Lattice's own source checkout, when the server runs from one; an npm install has no source to fix. */
export function latticeSourceTarget(root = packageRoot): AnnotationTarget | null {
  if (!fs.existsSync(path.join(root, '.git')) || !fs.existsSync(path.join(root, 'src'))) return null;
  return { kind: 'lattice', workingDirectory: root, label: 'Lattice UI' };
}

function describe(item: Annotation, index: number, imagePath: (id: string, variant: AnnotationImageVariant) => string): string {
  const ctx = item.context;
  const lines = [
    `## ${index + 1}. ${item.note.split('\n')[0].slice(0, 120) || '(no note)'}`,
    '',
    'Note, as written:',
    item.note.split('\n').map((line) => `> ${line}`).join('\n'),
    '',
    `- Screen: ${ctx.screen} (${ctx.url})`,
    `- Viewport: ${ctx.viewport.width}×${ctx.viewport.height}, ${ctx.device}`,
    `- Picked: ${ctx.mode === 'region' ? 'a dragged region' : 'one element'} at x=${ctx.rect.x} y=${ctx.rect.y}, ${ctx.rect.width}×${ctx.rect.height}`,
  ];
  if (ctx.components.length) lines.push(`- React components, nearest first: ${ctx.components.join(' < ')}`);
  if (ctx.selector) lines.push(`- Selector: \`${ctx.selector}\``);
  if (ctx.text) lines.push(`- Text in it: "${ctx.text.replace(/\s+/g, ' ').slice(0, 200)}"`);
  if (ctx.conversationId) lines.push(`- The screen showed session ${ctx.conversationId}`);
  if (item.images.crop) lines.push(`- Close-up screenshot: ${imagePath(item.id, 'crop')}`);
  if (item.images.full) lines.push(`- Whole screen, with the spot outlined: ${imagePath(item.id, 'full')}`);
  lines.push(`- Annotation id: ${item.id}`);
  return lines.join('\n');
}

export function buildFixPrompt(items: Annotation[], imagePath: (id: string, variant: AnnotationImageVariant) => string): string {
  const one = items.length === 1;
  return [
    one
      ? 'I pinned a note on part of the Lattice screen. Fix what it asks for.'
      : `I pinned ${items.length} notes on parts of the Lattice screen. Fix what each asks for.`,
    '',
    'For each one: open its screenshots first and look at the pixels, then find the component it names and change it.',
    'When you are done, load the screen in a browser at the same viewport, take a screenshot that shows the fix, and',
    'tell me per note what you changed, with the screenshot.',
    '',
    ...items.map((item, index) => describe(item, index, imagePath)),
  ].join('\n');
}
