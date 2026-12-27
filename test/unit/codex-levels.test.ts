import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readCodexLevels } from '../../src/services/infrastructure/codex-levels.js';
import { codexDefaultEffortForModel, codexEffortColumns, effortsForCodexModel } from '../../src/constants/codex-models.js';

it('uses only supported levels from the local catalogue and keeps new modes opt-in', async () => {
  const home = await mkdtemp(join(tmpdir(), 'codex-levels-'));
  const file = join(home, 'models_cache.json');
  const slug = 'gpt-6.3-astra';
  try {
    expect(await readCodexLevels(home)).toEqual({});
    const rows = ['medium', 'high', 'future_mode', 'high', 'constructor', null].map(effort => ({ effort }));
    await writeFile(file, JSON.stringify({ models: [
      { slug, supported_reasoning_levels: rows, instructions: 'private' },
      { slug: 'unknown', supported_reasoning_levels: rows },
      { slug: 'gpt-6-astra', supported_reasoning_levels: [] },
    ] }));
    const levels = await readCodexLevels(home);
    expect(levels).toEqual({ [slug]: ['medium', 'high', 'future_mode'] });
    expect(effortsForCodexModel(slug, levels)).not.toContain('persistent');
    expect(effortsForCodexModel('gpt-6-astra', levels)).toContain('ultra');
    expect(codexEffortColumns(levels).map(e => e.label)).toContain('Future mode');
    expect(codexEffortColumns(levels).map(e => e.id)).not.toContain('persistent');
    expect(codexDefaultEffortForModel(slug, 'xhigh', levels)).toBe('high');
    await writeFile(file, '{');
    expect(await readCodexLevels(home)).toEqual({});
  } finally {
    await rm(home, { recursive: true });
  }
});
