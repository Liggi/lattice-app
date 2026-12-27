import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'dist' || entry.name === 'dist-staging' || entry.name === 'node_modules') continue;
      walkTsFiles(full, out);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

function rel(file: string): string {
  return path.relative(REPO_ROOT, file).replace(/\\/g, '/');
}

describe('architecture invariants', () => {
  // CLAUDE-19: Single session streaming pipeline — restrict raw EventSource in src/web/**
  it('CLAUDE-19: new EventSource() in src/web/** is restricted to ActivityStreamContext and ClaudeLoginTerminal', () => {
    const ALLOWED_EVENT_SOURCE = new Set<string>([
      'src/web/chat/contexts/ActivityStreamContext.tsx',
      'src/web/chat/components/Settings/ClaudeLoginTerminal.tsx',
    ]);

    const violations: string[] = [];
    for (const file of walkTsFiles(path.join(REPO_ROOT, 'src/web'))) {
      const content = fs.readFileSync(file, 'utf8');
      if (/\bnew\s+EventSource\s*\(/.test(content)) {
        const relPath = rel(file);
        if (!ALLOWED_EVENT_SOURCE.has(relPath)) {
          violations.push(`${relPath}: unexpected direct EventSource usage (use @liggi/agent-ui-harness SSEClient or ActivityStreamContext)`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  // CLAUDE-15: Canonical /api/conv/* surface — ban legacy /api/conversations/ literals in web and routes
  it('CLAUDE-15: no legacy /api/conversations/ route literals in src/web/** or src/routes/**', () => {
    const legacyRouteRe = /['"`][^'"`]*\/api\/conversations\//;
    const violations: string[] = [];

    for (const root of ['src/web', 'src/routes']) {
      for (const file of walkTsFiles(path.join(REPO_ROOT, root))) {
        const content = fs.readFileSync(file, 'utf8');
        if (legacyRouteRe.test(content)) {
          violations.push(`${rel(file)}: references legacy /api/conversations/ route (use canonical /api/conv/*)`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  // CLAUDE-12: Header and sidebar widget error isolation boundaries
  it('CLAUDE-12: PlanUsageControl renders inside <Contained> and CrossSessionSidebar inside <ErrorBoundary>', () => {
    const headerFiles = [
      'src/web/chat/components/ConversationHeader/ConversationHeader.tsx',
      'src/web/chat/components/NewSessionView/NewSessionView.tsx',
      'src/web/chat/components/CrossSessionSidebar/CrossSessionSidebar.tsx',
    ];
    const widgets = ['PlanUsageControl'];
    const violations: string[] = [];

    for (const relPath of headerFiles) {
      const content = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
      for (const widget of widgets) {
        const jsxUseRe = new RegExp(`<${widget}\\b`, 'g');
        const matches = [...content.matchAll(jsxUseRe)];
        expect(matches.length, `${relPath} should render <${widget} />`).toBeGreaterThan(0);
        for (const match of matches) {
          const idx = match.index ?? 0;
          const windowBefore = content.slice(Math.max(0, idx - 120), idx);
          const windowAfter = content.slice(idx, idx + 400);
          if (!/<Contained\b[^>]*>\s*$/.test(windowBefore) || !/\/>\s*<\/Contained>/.test(windowAfter)) {
            violations.push(`${relPath}: <${widget} /> is not wrapped directly inside <Contained>...</Contained>`);
          }
        }
      }
    }

    const sidebarPath = 'src/web/chat/components/CrossSessionSidebar/CrossSessionSidebar.tsx';
    const sidebarContent = fs.readFileSync(path.join(REPO_ROOT, sidebarPath), 'utf8');
    const sidebarFnMatch = sidebarContent.match(/export\s+function\s+CrossSessionSidebar\b[\s\S]{0,400}/);
    expect(sidebarFnMatch).not.toBeNull();
    if (sidebarFnMatch && !/<ErrorBoundary\b[^>]*>[\s\S]*<CrossSessionSidebarContent\b/.test(sidebarFnMatch[0])) {
      violations.push(`${sidebarPath}: CrossSessionSidebar must wrap CrossSessionSidebarContent inside <ErrorBoundary>`);
    }

    expect(violations).toEqual([]);
  });

  // ARCH-04: Toolkit-only unit tests belong in packages/toolkit/src/__tests__/, not root test/unit/
  it('ARCH-04: root test/unit/** does not accumulate new toolkit-only tests outside packages/toolkit/', () => {
    // Pre-existing root DOM tests for toolkit components before packages/toolkit has its own DOM runner.
    // Do not add new toolkit-only tests here; keep toolkit tests under packages/toolkit/src/__tests__/.
    const LEGACY_TOOLKIT_ROOT_TESTS = new Set<string>([
      'test/unit/background-bash-card.test.tsx',
      'test/unit/composer-model-identity.test.tsx',
      'test/unit/model-effort-pad.test.tsx',
    ]);

    const unitDir = path.join(REPO_ROOT, 'test/unit');
    const violations: string[] = [];
    for (const entry of fs.readdirSync(unitDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) continue;
      const full = path.join(unitDir, entry.name);
      const relPath = rel(full);
      if (LEGACY_TOOLKIT_ROOT_TESTS.has(relPath)) continue;

      const content = fs.readFileSync(full, 'utf8');
      const importsToolkit = /from\s+['"](?:@liggi\/agent-ui-toolkit(?:\/[^'"]*)?|\.\.\/\.\.\/packages\/toolkit\/[^'"]*)['"]/.test(content);
      const importsApp = /from\s+['"](?:@\/|\.\.\/\.\.\/src\/)/.test(content);
      if (importsToolkit && !importsApp) {
        violations.push(`${relPath}: toolkit-only test lives in root test/unit/ — move it into packages/toolkit/src/__tests__/`);
      }
    }

    expect(violations).toEqual([]);
  });
});
