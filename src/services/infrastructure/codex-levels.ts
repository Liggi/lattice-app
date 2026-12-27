import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CODEX_MODELS, type CodexLevels } from '../../constants/codex-models.js';
import { parseJson } from '../../utils/json.js';
import { createLogger } from './logger.js';

const log = createLogger('codex-levels');

// The CLI refreshes this catalogue itself. Only send effort identifiers for
// models Lattice offers, never the instructions or other fields in the cache.
export async function readCodexLevels(home = process.env.CODEX_HOME || join(homedir(), '.codex')): Promise<CodexLevels> {
  const levels: CodexLevels = {};
  try {
    const cache = parseJson(await readFile(join(home, 'models_cache.json'), 'utf8')) as {
      models: Array<{ slug: string; supported_reasoning_levels?: Array<{ effort?: unknown } | null> } | null>;
    };
    for (const entry of cache.models) {
      if (!entry || !CODEX_MODELS.some(model => model.id === entry.slug && model.composerSelectable)) continue;
      const rows = entry.supported_reasoning_levels;
      if (!Array.isArray(rows)) continue;
      const ids = new Set<string>();
      for (const row of rows) {
        const id = row?.effort;
        if (typeof id === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(id) && !Object.hasOwn(Object.prototype, id)) ids.add(id);
      }
      if (ids.size) levels[entry.slug] = [...ids];
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log.warn('Could not read Codex reasoning levels, using bundled levels');
  }
  return levels;
}
