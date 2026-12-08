import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { accent } from '../tokens.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_ROOT = path.resolve(__dirname, '..');

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'stories') continue;
      walkSourceFiles(full, out);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.(test|spec|stories|ct)\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

function rel(file: string): string {
  return path.relative(SRC_ROOT, file).replace(/\\/g, '/');
}

describe('toolkit invariants', () => {
  // TK-05: Shiki theme must come from ToolkitProvider context, never hardcoded
  it('TK-05: every file importing shiki calls useToolkitTheme() and passes no hardcoded theme literal', () => {
    const violations: string[] = [];
    const shikiImportRe = /from\s+['"]shiki['"]/;
    const hardcodedThemeCallRe = /\b(?:codeToHtml|codeToTokens)\s*\([\s\S]{0,250}?\btheme\s*:\s*['"`](?:github-dark|github-light|one-dark-pro|[^'"`]+)['"`]/;

    for (const file of walkSourceFiles(SRC_ROOT)) {
      const content = fs.readFileSync(file, 'utf8');
      if (!shikiImportRe.test(content)) continue;

      if (!/\buseToolkitTheme\s*\(/.test(content)) {
        violations.push(`${rel(file)}: imports shiki without calling useToolkitTheme()`);
      }
      if (hardcodedThemeCallRe.test(content)) {
        violations.push(`${rel(file)}: passes hardcoded theme literal to shiki codeToHtml/codeToTokens`);
      }
    }

    expect(violations).toEqual([]);
  });

  // TK-03: Per-tool accent card tints must be neutral ('') or alpha-modified transparent classes
  it('TK-03: accent[k].card entries are empty or use only alpha-modified bg-*-*/<alpha> classes', () => {
    const violations: string[] = [];

    for (const [key, entry] of Object.entries(accent)) {
      const card = entry.card.trim();
      if (card === '') continue;

      const tokens = card.split(/\s+/);
      const bgTokens = tokens.filter((t) => /(?:^|:)bg-/.test(t));
      for (const token of bgTokens) {
        if (!/^(?:dark:)?bg-[a-z]+-\d+\/\d+$/.test(token)) {
          violations.push(`accent.${key}.card has non-alpha background class: ${token}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  // TK-02: Product-independence boundary
  it('TK-02: toolkit source stays free of escaping imports, /api/ routes, useTeamColor, and Lattice CLI coupling', () => {
    const violations: string[] = [];

    // Pre-existing product leak in BashTool.tsx:161 (postsExplainBack matches
    // `lattice explain ... --rubric`). Keep allowlisted here so no new tool
    // component introduces product coupling.
    const LATTICE_CLI_ALLOWLIST = new Set<string>([
      'components/tools/BashTool.tsx',
    ]);

    const importSpecRe = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
    const apiRouteRe = /['"`]\/api\/[^'"`\s]+['"`]/;
    const useTeamColorRe = /\buseTeamColor\b/;
    const latticeCliRe = /\blattice\s+(?:explain|session|run|job|feedback|host-integration)\b/;

    for (const file of walkSourceFiles(SRC_ROOT)) {
      const relPath = rel(file);
      const content = fs.readFileSync(file, 'utf8');

      // 1. No relative imports escaping packages/toolkit/src/ and no app '@/' alias
      for (const match of content.matchAll(importSpecRe)) {
        const spec = match[1] ?? match[2];
        if (!spec) continue;
        if (spec.startsWith('@/')) {
          violations.push(`${relPath}: disallowed app alias import '${spec}'`);
          continue;
        }
        if (spec.startsWith('.')) {
          const resolved = path.resolve(path.dirname(file), spec);
          const relToSrc = path.relative(SRC_ROOT, resolved);
          if (relToSrc.startsWith('..') || path.isAbsolute(relToSrc)) {
            violations.push(`${relPath}: relative import escapes packages/toolkit/src/: '${spec}'`);
          }
        }
      }

      // 2. No /api/ route literals
      if (apiRouteRe.test(content)) {
        violations.push(`${relPath}: contains product /api/ route literal`);
      }

      // 3. No useTeamColor coupling
      if (useTeamColorRe.test(content)) {
        violations.push(`${relPath}: references product hook useTeamColor`);
      }

      // 4. No hardcoded Lattice CLI patterns (except explicitly allowlisted legacy site)
      if (!LATTICE_CLI_ALLOWLIST.has(relPath) && latticeCliRe.test(content)) {
        violations.push(`${relPath}: contains hardcoded lattice CLI command pattern`);
      }
    }

    expect(violations).toEqual([]);
  });

  // TK-04: Tool cards must share CollapsibleToolCard chrome
  it('TK-04: every tool component in components/tools/*.tsx imports CollapsibleToolCard unless allowlisted', () => {
    const toolsDir = path.join(SRC_ROOT, 'components', 'tools');

    const COLLAPSIBLE_ALLOWLIST = new Set<string>([
      // Intentionally renders interactive DecisionCard instead of a collapsible tool card.
      'AskUserQuestionTool.tsx',
      // Pre-existing drift: uses raw Collapsible from ../ui/collapsible.js. Do not add new exceptions.
      'SearchTool.tsx',
    ]);

    const violations: string[] = [];
    for (const entry of fs.readdirSync(toolsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tsx')) continue;
      if (/\.(test|spec|stories|ct)\.tsx$/.test(entry.name)) continue;
      if (COLLAPSIBLE_ALLOWLIST.has(entry.name)) continue;

      const content = fs.readFileSync(path.join(toolsDir, entry.name), 'utf8');
      if (!/\bCollapsibleToolCard\b/.test(content)) {
        violations.push(`components/tools/${entry.name}: must import and render CollapsibleToolCard`);
      }
    }

    expect(violations).toEqual([]);
  });

  // TK-06: Pending streaming tools use generic loading card via getToolConfig() unless explicitly interactive/long-running
  it('TK-06: ToolContent pending early-returns are restricted to the custom-streaming allowlist', () => {
    const toolContentPath = path.join(SRC_ROOT, 'components', 'ToolContent.tsx');
    const content = fs.readFileSync(toolContentPath, 'utf8');
    const pendingMatch = content.match(/if\s*\(\s*isPending\s*\)\s*\{([\s\S]*?)const\s+getToolConfig\s*=/);
    expect(pendingMatch, 'ToolContent.tsx must contain an if (isPending) block leading into getToolConfig').not.toBeNull();

    // Only interactive or long-running streaming tools render their full card while pending.
    // Standard file/edit/search/web tools must add a case to getToolConfig() so pending renders
    // the non-collapsible generic loading card with spinner.
    const CUSTOM_PENDING_ALLOWLIST = new Set<string>([
      'Task',
      'Agent',
      'TaskOutput',
      'AskUserQuestion',
      'Bash',
      'Monitor',
      'ScheduleWakeup',
      'Skill',
    ]);

    const violations: string[] = [];
    const pendingPrelude = pendingMatch?.[1] ?? '';
    for (const m of pendingPrelude.matchAll(/toolName\s*===\s*['"]([^'"]+)['"]/g)) {
      const name = m[1];
      if (!CUSTOM_PENDING_ALLOWLIST.has(name)) {
        violations.push(
          `components/ToolContent.tsx: unexpected pending early-return for '${name}' — route standard tools through getToolConfig() instead`,
        );
      }
    }

    expect(violations).toEqual([]);
  });
});
