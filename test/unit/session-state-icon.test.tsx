/**
 * The state icon's inputs: which solid a session or worker is drawn as, how
 * full its context level is, and that one tree carries every state.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionStateIcon, contextLevel } from '@/web/chat/components/shared/session-state-icon/SessionStateIcon';
import { contextUsed, workerGlyph } from '@/web/chat/components/shared/session-state-icon/worker-glyph';

describe('workerGlyph', () => {
  it('draws the provider as the solid', () => {
    expect(workerGlyph({ provider: 'claude', model: 'claude-opus-5-5' })).toBeUndefined();
    expect(workerGlyph({ provider: 'codex', model: 'gpt-5.5' })).toEqual({ shape: 'octa' });
    expect(workerGlyph({ provider: 'antigravity', model: 'agy:gemini-4-neon-high' })).toEqual({ shape: 'prism' });
    expect(workerGlyph({ model: 'gemini-4-pro' })).toEqual({ shape: 'prism' });
  });

  it('gives a Claude worker on Fable the cube with a lit core', () => {
    expect(workerGlyph({ provider: 'claude', model: 'claude-fable-5-2' })).toEqual({ shape: 'cube', core: true });
  });

  it('keeps the chief of staff a bulb whatever it runs on', () => {
    const role = { label: 'Chief of staff', chiefOfStaff: true };
    expect(workerGlyph({ provider: 'claude', model: 'claude-fable-5-2', role })).toEqual({ shape: 'bulb' });
    expect(workerGlyph({ provider: 'codex', model: null, role })).toEqual({ shape: 'bulb' });
  });

  it('is the plain cube when nothing is known', () => {
    expect(workerGlyph({})).toBeUndefined();
    expect(workerGlyph({ provider: null, model: null })).toBeUndefined();
  });
});

describe('contextUsed', () => {
  it('is the context size against the size the server compacts at', () => {
    expect(contextUsed({ contextTokens: 100_000, contextLimitTokens: 400_000 })).toBe(0.25);
    expect(contextUsed({ contextTokens: 500_000, contextLimitTokens: 400_000 })).toBe(1);
  });

  it('falls back to the default threshold for the model when the server sent none', () => {
    expect(contextUsed({ contextTokens: 100_000, provider: 'claude', model: 'claude-fable-5-2' })).toBe(0.25);
    expect(contextUsed({ contextTokens: 100_000, provider: 'codex', model: 'gpt-5.5' })).toBe(0.5);
  });

  it('is null when the size is not known', () => {
    expect(contextUsed({ contextTokens: null, contextLimitTokens: 400_000 })).toBeNull();
    expect(contextUsed({ contextLimitTokens: 400_000 })).toBeNull();
    expect(contextUsed({ contextTokens: 0, contextLimitTokens: 400_000 })).toBeNull();
  });
});

describe('SessionStateIcon', () => {
  const render = (props: Parameters<typeof SessionStateIcon>[0]) => renderToStaticMarkup(<SessionStateIcon {...props} />);

  it('draws no level without a context reading', () => {
    expect(contextLevel(undefined)).toBeUndefined();
    expect(contextLevel(null)).toBeUndefined();
    expect(contextLevel(0)).toBeUndefined();
    expect(contextLevel(Number.NaN)).toBeUndefined();
    expect(contextLevel(1.4)).toBe(1);
    expect(render({ state: { kind: 'idle' }, variant: 'session' })).not.toContain('ssi-liquid');
    expect(render({ state: { kind: 'idle' }, variant: 'session', context: null })).not.toContain('ssi-liquid');
  });

  it('fills the side faces to the context level', () => {
    const html = render({ state: { kind: 'idle' }, variant: 'session', context: 0.72 });
    expect(html).toContain('data-context="72"');
    expect(html).toContain('--ssi-level:0.72');
    expect(html.match(/class="ssi-liquid/g)).toHaveLength(2); // one per side face
  });

  it('keeps one tree across states, told apart by data-kind', () => {
    const shape = (html: string) => html.replace(/ data-(kind|level)="[^"]*"/g, '').replace(/--ssi-fresh:[^;"]*/g, '');
    const idle = render({ state: { kind: 'idle' }, variant: 'session' });
    for (const state of [{ kind: 'working', level: 2 }, { kind: 'needs-you', strength: 0.4 }, { kind: 'failed' }, { kind: 'compacting' }] as const) {
      const html = render({ state, variant: 'session' });
      expect(html).toContain(`data-kind="${state.kind}"`);
      expect(shape(html)).toBe(shape(idle));
    }
    expect(render({ state: { kind: 'working', level: 3 }, variant: 'project' })).toContain('data-level="3"');
  });

  it('lights a working project node by node, with no trace round it', () => {
    const html = render({ state: { kind: 'working', level: 2 }, variant: 'project' });
    expect(html.match(/class="ssi-lat-node"/g)).toHaveLength(27);
    expect(html.match(/--ssi-depth:/g)).toHaveLength(27); // each node's place in the wave
    expect(html).not.toContain('ssi-trace');
    expect(render({ state: { kind: 'working' }, variant: 'session' })).toContain('ssi-trace');
  });

  it('draws the core on the cube only, and never a level on a project', () => {
    expect(render({ state: { kind: 'idle' }, variant: 'session', glyph: { shape: 'cube', core: true } })).toContain('ssi-core');
    expect(render({ state: { kind: 'idle' }, variant: 'session', glyph: { shape: 'octa', core: true } })).not.toContain('ssi-core');
    const project = render({ state: { kind: 'idle' }, variant: 'project', context: 0.5 });
    expect(project).toContain('ssi-lattice');
    expect(project).not.toContain('ssi-liquid');
  });
});
