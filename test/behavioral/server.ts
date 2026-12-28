/**
 * Behavioral Test Server
 *
 * Boots a real LatticeServer and pins an in-process ScenarioProcessAdapter as
 * the harness session manager's ProcessAdapter. The adapter replays scenario
 * JSON (from test/behavioral/scenarios/) directly, replacing the ProcessDaemon
 * + claude-stub.mjs executable pair. The stub-equivalent process stays alive
 * across turns, enabling multi-turn behavioral contract testing via API +
 * Playwright.
 *
 * test/browser starts one of these for each of its workers, with:
 *   TEST_AGENTS=puppets  agents that act only when told to (puppets.ts)
 *   TEST_DIST=<folder>   the client build to serve, instead of dist/web
 *   TEST_PLUGINS=<folder> plugin packages to load, each a folder of its own in it
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// =============================================================================
// PHASE 1: Ephemeral HOME (MUST happen before any app imports)
// =============================================================================

const TEST_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-behavioral-'));
const TEST_PORT = Number(process.env.TEST_PORT ?? '4200');
// The server picks <config dir>/daemon.sock (see resolve-socket-path.ts); the
// in-process daemon below must listen there, or the server spawns a real one.
const TEST_DAEMON_SOCKET = path.join(TEST_HOME, '.lattice', 'daemon.sock');

process.env.HOME = TEST_HOME;
// An inherited LATTICE_CONFIG_DIR (every agent shell on a live Lattice has one)
// would otherwise point this server, and /api/test/reset, at the live data.
process.env.LATTICE_CONFIG_DIR = path.join(TEST_HOME, '.lattice');
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = process.env.BEHAVIORAL_LOG_LEVEL ?? 'warn';
// Scripted agents ask through the real route, whose check of a card would otherwise call a model with the developer's key.
delete process.env.ANTHROPIC_API_KEY;

// Isolate harness init from prod daemon socket.
process.env.LATTICE_DAEMON_SOCKET = TEST_DAEMON_SOCKET;
process.env.CUI_DAEMON_SOCKET = TEST_DAEMON_SOCKET;

// Default scenario — tests can override via /api/test/set-scenario before spawning
const scenariosDir = path.join(process.cwd(), 'test', 'behavioral', 'scenarios');
process.env.AGENT_STUB_SCENARIO = path.join(scenariosDir, 'simple-response.json');

fs.mkdirSync(path.join(TEST_HOME, '.lattice', 'logs'), { recursive: true });
fs.mkdirSync(path.join(TEST_HOME, '.claude', 'projects'), { recursive: true });

const testPlugins = process.env.TEST_PLUGINS ? fs.readdirSync(process.env.TEST_PLUGINS) : [];
if (process.env.TEST_PLUGINS) fs.cpSync(process.env.TEST_PLUGINS, path.join(TEST_HOME, '.lattice', 'plugins', 'node_modules'), { recursive: true });

fs.writeFileSync(
  path.join(TEST_HOME, '.lattice', 'config.json'),
  JSON.stringify({ server: { host: '127.0.0.1', port: TEST_PORT }, plugins: testPlugins })
);

// =============================================================================
// PHASE 1b: Stale-build gate
//
// This suite exercises dist/web — the BUILT frontend — not src/web. A green
// run therefore only vouches for commits that have been built; on 2026-08-28
// a broken client commit passed 84/84 because dist still held the previous
// build. Refuse to boot when any file under src/web is newer than the build,
// so staleness fails loudly instead of silently testing the wrong code.
// =============================================================================

const distWebPath = process.env.TEST_DIST ?? path.join(process.cwd(), 'dist', 'web');

if (process.env.BEHAVIORAL_ALLOW_STALE_DIST !== '1') {
  const distIndex = path.join(distWebPath, 'index.html');
  const srcWebDir = path.join(process.cwd(), 'src', 'web');
  if (!fs.existsSync(distIndex)) {
    console.error(
      `[behavioral] dist/web/index.html not found — run \`pnpm build\` before the behavioral suite.`
    );
    process.exit(1);
  }
  const builtAt = fs.statSync(distIndex).mtimeMs;
  let newestSrc: string | null = null;
  let newestSrcMtime = 0;
  for (const entry of fs.readdirSync(srcWebDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    const mtime = fs.statSync(full).mtimeMs;
    if (mtime > newestSrcMtime) {
      newestSrcMtime = mtime;
      newestSrc = full;
    }
  }
  if (newestSrcMtime > builtAt) {
    console.error(
      `[behavioral] dist/web is STALE: ${newestSrc} is newer than the build ` +
        `(${new Date(newestSrcMtime).toISOString()} > ${new Date(builtAt).toISOString()}).\n` +
        `This suite tests the BUILT frontend — a green run against a stale build proves nothing ` +
        `about your client changes. Run \`pnpm build\`, then re-run. ` +
        `(Deliberate override: BEHAVIORAL_ALLOW_STALE_DIST=1)`
    );
    process.exit(1);
  }
}

// =============================================================================
// PHASE 2: Dynamic imports (after HOME is set)
// =============================================================================

const { LatticeServer } = await import('../../src/lattice-server.js');
const { ConversationService } = await import('../../src/services/sessions/conversation-service.js');
const { SessionInfoService } = await import('../../src/services/sessions/session-info-service.js');
const { InsightsEngine } = await import('../../src/services/insights/insights-engine.js');
const { TurnRepository } = await import('../../src/services/sessions/turn-repository.js');
const { claudePlanUsage } = await import('../../src/services/infrastructure/claude-plan-usage.js');
const { codexPlanUsage } = await import('../../src/services/infrastructure/codex-plan-usage.js');
const { geminiPlanUsage } = await import('../../src/services/infrastructure/gemini-plan-usage.js');
const { CassetteAdapter } = await import('@liggi/agent-ui-harness/server');
const { ScenarioProcessAdapter } = await import('./scenario-process-adapter.js');
const { PuppetAdapter, puppets } = await import('./puppets.js');
const { PACE } = await import('../../src/utils/worker-stations.js');
const { getWorkerActivityService } = await import('../../src/services/sessions/worker-activity.js');
const { ProcessDaemon } = await import('../../src/process-daemon/process-daemon.js');
const { daemonIdentity, loadClaudeEnvOverrides } = await import('../../src/process-daemon/daemon-identity.js');

// =============================================================================
// PHASE 3: In-process daemon (socket placeholder — never used for spawns)
//
// lattice-server's setupHarness() unconditionally connects a ProcessManagerClient
// to the daemon socket. We start an in-process ProcessDaemon on the ephemeral
// socket to satisfy that connection. Poisoned executable path ensures any spawn
// that bypasses the ScenarioProcessAdapter pin (e.g. after a harness update)
// FAILS LOUDLY rather than silently running the real claude CLI.
// =============================================================================

const daemon = new ProcessDaemon({
  socketPath: TEST_DAEMON_SOCKET,
  claudeExecutablePath: '/nonexistent/claude-blocked-by-behavioral-tests',
  // The identity the server wants from a daemon it would start itself
  // (ensure-daemon.ts); without it the server stops this daemon as stale.
  identity: daemonIdentity(path.join(process.cwd(), 'src', 'process-daemon', 'index.ts'), loadClaudeEnvOverrides()),
});
await daemon.start();
console.log(`[behavioral] Test daemon ready on ${TEST_DAEMON_SOCKET} (harness-connection only)`);

// =============================================================================
// PHASE 4: Boot server
// =============================================================================

const server = new LatticeServer({ port: TEST_PORT });
const express = await import('express');
const app = server.getApp();

// Serve built static files
const indexPath = path.join(distWebPath, 'index.html');

if (!fs.existsSync(indexPath)) {
  console.error(`[behavioral] ERROR: dist/web/index.html not found. Run 'pnpm build' first.`);
  process.exit(1);
}

const distRouter = express.Router();
distRouter.use(express.default.static(distWebPath));
app.use(distRouter);

// The header asks for each plan's usage, and reading Claude's runs the real CLI.
for (const plan of [claudePlanUsage, codexPlanUsage, geminiPlanUsage]) {
  (plan as any).get = async () => ({ state: 'unavailable', reason: 'Not read in tests', checkedAt: Date.now() });
}

// Stub expensive polling endpoints
app.get('/api/system/commands', (_req: any, res: any) => res.json({ commands: [] }));

// =============================================================================
// Test control endpoints
// =============================================================================

const cassettesDir = path.join(process.cwd(), 'test', 'behavioral', 'cassettes');
let originalAdapter: any = null; // Stashed when cassette is active

// One step for the scripted agent in this session (TEST_AGENTS=puppets).
app.post('/api/test/act/:sessionId', (req: any, res: any) => {
  const puppet = puppets.get(req.params.sessionId);
  if (!puppet) {
    res.status(404).json({ error: `No scripted agent for ${req.params.sessionId}` });
    return;
  }
  puppet.act(req.body);
  res.json({ ok: true });
});

// What that agent was started with, preamble and all, and what it has been sent since.
app.get('/api/test/told/:sessionId', (req: any, res: any) => {
  const puppet = puppets.get(req.params.sessionId);
  res.json({ told: puppet?.told ?? null, heard: puppet?.heard ?? [], process: puppet?.processId ?? null });
});

// One of Lattice's own events in a session's log, for what no scripted agent does, such as a retry circuit opening.
app.post('/api/test/event/:sessionId', (req: any, res: any) => {
  const { type, data } = req.body as { type: string; data: Record<string, unknown> };
  const log = (server as any).harnessRuntime?.sessionManager?.getLog(req.params.sessionId);
  if (!log) {
    res.status(404).json({ error: `No log for ${req.params.sessionId}` });
    return;
  }
  log.append(type, data, 'test-event', req.params.sessionId);
  res.json({ ok: true });
});

// Moves everything a session has done this many minutes back.
app.post('/api/test/backdate/:sessionId', (req: any, res: any) => {
  const ms = Number((req.body as { minutes: number }).minutes) * 60_000;
  (SessionInfoService.getInstance() as any).db.prepare('UPDATE harness_events SET timestamp = timestamp - ? WHERE session_id = ?').run(ms, req.params.sessionId);
  res.json({ ok: true });
});

// A question of the agent's to the user, as `lattice ask` puts it.
app.post('/api/test/ask/:sessionId', async (req: any, res: any) => {
  try {
    const { question, options } = req.body as { question: string; options: string[] };
    const { recordCodexQuestion } = await import('../../src/services/sessions/decisions.js');
    await recordCodexQuestion(req.params.sessionId, { id: `asked-${Date.now()}`, shownAtOnce: true, question, options: options.map((label) => ({ label })) });
    res.json({ ok: true });
  } catch (error) {
    console.error('[behavioral] Ask error:', error);
    res.status(500).json({ error: String(error) });
  }
});

// How long new work goes on before a worker walks to a place for it. Without a number, the app's own.
const realPace = { ...PACE };
app.post('/api/test/walks-after', (req: any, res: any) => {
  const { ms } = req.body as { ms?: number };
  Object.assign(PACE, ms === undefined ? realPace : { lasts: ms, stays: ms });
  res.json({ ok: true });
});

// What a model writes in the real app: a conversation's name, and the line on a worker's card.
app.post('/api/test/describe/:sessionId', async (req: any, res: any) => {
  try {
    const { sessionId } = req.params;
    const { name, line, coordinator } = req.body as { name?: string; line?: string; coordinator?: string };
    const sessionInfo = SessionInfoService.getInstance();
    if (name) await sessionInfo.updateSessionInfo(sessionId, { custom_name: name });
    if (line) {
      if (!coordinator) throw new Error('A line on a worker\'s card needs its coordinator');
      const db = (sessionInfo as any).db;
      const { seq } = db.prepare("SELECT MAX(seq) seq FROM harness_events WHERE session_id = ? AND type = 'input:sent'").get(sessionId);
      if (seq === null) throw new Error(`${sessionId} has not been sent anything yet`);
      db.prepare('INSERT OR REPLACE INTO worker_activity (worker, coordinator, text, turn_seq, evidence_seq, model, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(sessionId, coordinator, line, seq, seq, 'test', new Date().toISOString());
      getWorkerActivityService().emit('changed', { coordinator, worker: sessionId });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('[behavioral] Describe error:', error);
    res.status(500).json({ error: String(error) });
  }
});

// Turns session names on, with these answers in the model's place: the last rule
// whose words are in what the model would read names the session, and none declines.
app.post('/api/test/names', async (req: any, res: any) => {
  const { rules } = req.body as { rules: { when: string; name: string | null; afterMs?: number; topicUnclear?: boolean }[] };
  const { anthropicService } = await import('../../src/services/insights/anthropic-service.js');
  const { __setGenerationOverridesForTests } = await import('../../src/services/infrastructure/generation-gates.js');
  __setGenerationOverridesForTests({ insights: true });
  anthropicService.isConfigured = () => true;
  anthropicService.extractSessionInsights = async (text: string) => {
    const rule = rules.filter(({ when }) => text.includes(when)).at(-1);
    if (rule?.afterMs) await new Promise((resolve) => { setTimeout(resolve, rule.afterMs); });
    if (!rule?.name) return { context: null, theme: '', categories: null, tags: null };
    return { context: { project: 'Coast path', area: null, mission: rule.name, scope: 'feature' }, topicUnclear: rule.topicUnclear, theme: 'mapping', categories: null, tags: null };
  };
  res.json({ ok: true });
});

// And what it writes a long note comes to.
app.post('/api/test/describe-note/:itemId', (req: any, res: any) => {
  const { text, limit = null } = req.body as { text: string; limit?: string | null };
  (SessionInfoService.getInstance() as any).db.prepare('UPDATE character_items SET gist = ? WHERE item_id = ?').run(JSON.stringify({ text, limit }), req.params.itemId);
  res.json({ ok: true });
});

// And what it writes in a worker's journal of the last thing they reported. `NAME` is them.
app.post('/api/test/remember/:sessionId', async (req: any, res: any) => {
  const { title, line, quote } = req.body as { title: string; line: string; quote: string };
  const { sessionId } = req.params, { personOf, projectOf } = await import('../../src/services/sessions/people.js');
  const db = (SessionInfoService.getInstance() as any).db, who = personOf(sessionId)!, project = projectOf(sessionId);
  const { name } = db.prepare('SELECT name FROM character_people WHERE character_id = ?').get(who);
  const report = db.prepare("SELECT seq, timestamp AS at FROM harness_events WHERE session_id = ? AND type = 'worker:reported' AND json_extract(data, '$.worker') = ? AND instr(json_extract(data, '$.text'), ?) ORDER BY seq DESC LIMIT 1").get(project, sessionId, quote);
  if (!report) { res.status(404).json({ error: 'No report of theirs has those words' }); return; }
  const { from: began } = (await import('../../src/services/sessions/journal-evidence.js')).assignments(project).filter((each) => each.conversationId === sessionId && each.from <= report.at).pop()!;
  db.prepare('INSERT OR REPLACE INTO journal_read (conversation_id, began, source_id, character_id, project_id, read_to, reading) VALUES (?, ?, ?, ?, ?, ?, 1)').run(sessionId, began, project, who, project, report.seq);
  db.prepare('INSERT INTO journal_moments (id, character_id, project_id, conversation_id, began, source_id, seq, at, title, line, short, quote, settled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)')
    .run(`j:${sessionId}-${report.seq}`, who, project, sessionId, began, project, report.seq, report.at, title, line.replaceAll('NAME', name), title, quote);
  res.json({ ok: true });
});

// Set cassette for next spawn — replaces the ProcessAdapter with CassetteAdapter
app.post('/api/test/set-cassette', (req: any, res: any) => {
  const { cassette, timescale } = req.body as { cassette?: string; timescale?: number };
  if (!cassette) {
    res.status(400).json({ error: 'cassette name required' });
    return;
  }
  const cassettePath = path.join(cassettesDir, `${cassette}.jsonl`);
  if (!fs.existsSync(cassettePath)) {
    res.status(404).json({ error: `Cassette not found: ${cassettePath}` });
    return;
  }

  const harnessRuntime = (server as any).harnessRuntime;
  if (!harnessRuntime?.sessionManager) {
    res.status(500).json({ error: 'Harness not initialized' });
    return;
  }

  const sm = harnessRuntime.sessionManager;
  const content = fs.readFileSync(cassettePath, 'utf-8');
  const adapter = CassetteAdapter.fromString(content, { timescale: timescale ?? 0.05 });

  // Stash original adapter for restore on reset
  if (!originalAdapter) {
    originalAdapter = (sm as any).adapter;
  }
  (sm as any).adapter = adapter;

  console.log(`[behavioral] Cassette set: ${cassette} (timescale: ${timescale ?? 0.05})`);
  res.json({ ok: true, path: cassettePath });
});

// Set scenario for next spawn
app.post('/api/test/set-scenario', (req: any, res: any) => {
  const { scenario } = req.body as { scenario?: string };
  if (!scenario) {
    res.status(400).json({ error: 'scenario name required' });
    return;
  }
  const scenarioFile = path.join(scenariosDir, `${scenario}.json`);
  if (!fs.existsSync(scenarioFile)) {
    res.status(404).json({ error: `Scenario not found: ${scenarioFile}` });
    return;
  }
  // Update env for future spawns — ScenarioProcessAdapter reads it at spawn time
  process.env.AGENT_STUB_SCENARIO = scenarioFile;
  console.log(`[behavioral] Scenario set to: ${scenario}`);
  res.json({ ok: true, path: scenarioFile });
});

// Reset state between tests
app.post('/api/test/reset', async (_req: any, res: any) => {
  try {
    const registry = (server as any).activeConversationRegistry;
    if (registry?.clear) registry.clear();

    // Destroy all in-memory harness sessions so EventLogs don't leak between tests
    const sm = (server as any).harnessRuntime?.sessionManager;
    if (sm) {
      for (const id of sm.getSessionIds()) sm.destroy(id);
    }

    const convDb = (ConversationService.getInstance() as any).db;
    if (convDb) {
      convDb.exec('DELETE FROM conversation_segments');
      convDb.exec('DELETE FROM conversations');
    }

    const harnessRuntime = (server as any).harnessRuntime;
    if (harnessRuntime?.eventStorage) {
      const evtDb = (harnessRuntime.eventStorage as any).db;
      if (evtDb) evtDb.exec('DELETE FROM harness_events');
    }

    const sessionInfoDb = (SessionInfoService.getInstance() as any).db;
    if (sessionInfoDb) {
      sessionInfoDb.exec('DELETE FROM session_turns');
      sessionInfoDb.exec('DELETE FROM session_insights');
      sessionInfoDb.exec('DELETE FROM sessions');
    }

    // Reset scenario to default
    process.env.AGENT_STUB_SCENARIO = path.join(scenariosDir, 'simple-response.json');

    // Restore original adapter if cassette was active
    if (originalAdapter) {
      const sm = (server as any).harnessRuntime?.sessionManager;
      if (sm) (sm as any).adapter = originalAdapter;
      originalAdapter = null;
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('[behavioral] Reset error:', error);
    res.status(500).json({ error: 'Reset failed' });
  }
});

// Seed a conversation (creates conv record + segment so harness /start can resolve it)
app.post('/api/test/seed-conversation', async (req: any, res: any) => {
  try {
    const { provider, workingDirectory, coordinator } = req.body as {
      provider?: string;
      workingDirectory?: string;
      coordinator?: boolean;
    };

    const convService = ConversationService.getInstance();
    const cwd = workingDirectory ?? process.cwd();
    const usePending = (req.body as Record<string, unknown>).pending === true;

    // createConversation generates its own conv-* ID and requires a providerSessionId
    // for the initial segment. Use a placeholder — the harness /start route will
    // create a real session when the first message is sent.
    // When `pending: true`, use `pending-` prefix to match production behavior
    // (production creates conversations with pending- that should be updated on run:ready).
    const providerSessionId = usePending
      ? `pending-${Date.now()}`
      : `seed-${Date.now()}`;

    const { conversationId } = convService.createConversation({
      provider: (provider as 'claude') ?? 'claude',
      workingDirectory: cwd,
      providerSessionId,
      initialPrompt: '[test] seeded conversation',
      coordinator,
    });

    // The sidebar query JOINs conversations with sessions — without a sessions row
    // the conversation won't appear in the sidebar at all.
    const sessionInfoService = SessionInfoService.getInstance();
    await sessionInfoService.updateSessionInfo(conversationId, { archived: false });

    res.json({ ok: true, conversationId });
  } catch (error) {
    console.error('[behavioral] Seed error:', error);
    res.status(500).json({ error: 'Seed failed' });
  }
});

// Inject a message directly into harness event storage
app.post('/api/test/inject-message', (req: any, res: any) => {
  try {
    // `extra` adds to the event's data, such as a question's options.
    const { sessionId, role, content, extra } = req.body as {
      sessionId: string;
      role: string;
      content: string;
      extra?: Record<string, unknown>;
      timestamp?: string;
    };

    if (!sessionId || !role || !content) {
      res.status(400).json({ error: 'sessionId, role, and content required' });
      return;
    }

    const harnessRuntime = (server as any).harnessRuntime;
    const sm = harnessRuntime?.sessionManager;
    const storage = harnessRuntime?.eventStorage;
    if (!sm || !storage) {
      res.status(500).json({ error: 'Harness not initialized' });
      return;
    }

    // Prefer the live EventLog so SSE subscribers see the event in real time
    // (storage is also written via the EventLog's storage subscriber). Fall
    // back to a direct storage write only when there's no in-memory session
    // (e.g. post-destroy / post-restart fixtures).
    const log = sm.getLog(sessionId);
    const type = role === 'question' ? 'decision:asked' : role === 'user' ? 'input:sent' : role === 'worker' ? 'worker:reported' : role === 'agent' ? 'input:queued' : 'content';
    const data = role === 'question'
      ? { id: `question-${storage.count(sessionId)}`, question: content, requestKind: 'info', options: [], ...extra }
      : role === 'worker'
        ? { model: null, text: content, ...extra }
      : role === 'agent'
        ? { id: `agent-${storage.count(sessionId)}`, source: 'agent', text: content, ...extra }
      : role === 'user'
        ? { text: content }
        : { blocks: [{ type: 'text', text: content }] };

    let seq: number;
    if (log) {
      const event = log.append(type, data, 'test-inject', sessionId);
      seq = event.seq;
    } else {
      seq = storage.count(sessionId) + 1;
      storage.write({
        sessionId,
        runId: 'test-inject',
        seq,
        timestamp: Date.now(),
        type,
        data,
      });
    }

    res.json({ ok: true, messageId: `evt-${seq}` });
  } catch (error) {
    console.error('[behavioral] Inject message error:', error);
    res.status(500).json({ error: 'Inject failed' });
  }
});

// Seed insights for a session (for testing identity image + mission rendering)
app.post('/api/test/seed-insights', async (req: any, res: any) => {
  try {
    const { sessionId, context, theme, categories, tags, purpose, identityImage } = req.body as {
      sessionId: string;
      context?: { project?: string; area?: string; mission?: string; scope?: string };
      theme?: string;
      categories?: { primary: string; secondary: string[] };
      tags?: { complexity?: string };
      purpose?: string;
      identityImage?: string; // base64 JPEG data
    };

    if (!sessionId) {
      res.status(400).json({ error: 'sessionId required' });
      return;
    }

    const sessionInfoService = SessionInfoService.getInstance();
    const insightsEngine = new InsightsEngine(null, sessionInfoService);

    await insightsEngine.setInsightsRecord({
      session_id: sessionId,
      context: context ?? null,
      tags: tags ?? null,
      theme: theme ?? null,
      categories: (categories as import('../../src/types/session-categories.js').SessionCategorySet) ?? null,
      computed_at: new Date().toISOString(),
      stale: false,
      message_count: 1,
      patched_at: null,
      purpose: purpose ?? null,
    });

    if (identityImage) {
      await sessionInfoService.setIdentityImageIfMissing(sessionId, identityImage);
    }

    console.log(`[behavioral] Insights seeded for session: ${sessionId}`);
    res.json({ ok: true });
  } catch (error) {
    console.error('[behavioral] Seed insights error:', error);
    res.status(500).json({ error: 'Seed insights failed' });
  }
});

// Seed turns for a session (for testing insights panel timeline)
app.post('/api/test/seed-turns', async (req: any, res: any) => {
  try {
    const { sessionId, turns } = req.body as {
      sessionId: string;
      turns: Array<{
        turnNumber: number;
        timestamp?: string;
        headline: string;
        actions?: string[];
        tag?: string;
        icon?: string;
      }>;
    };

    if (!sessionId || !Array.isArray(turns) || turns.length === 0) {
      res.status(400).json({ error: 'sessionId and non-empty turns array required' });
      return;
    }

    const turnRepo = TurnRepository.getInstance();

    for (const turn of turns) {
      await turnRepo.save({
        id: `test-turn-${sessionId.slice(0, 8)}-${turn.turnNumber}`,
        session_id: sessionId,
        turn_number: turn.turnNumber,
        timestamp: turn.timestamp ?? new Date().toISOString(),
        headline: turn.headline,
        actions: JSON.stringify(turn.actions ?? ['Completed task']),
        tag: turn.tag ?? 'build',
        icon: turn.icon ?? '🔧',
        exit_code: 0,
        termination_reason: 'normal_completion',
        tool_count: 0,
        incomplete: 0,
      });
    }

    console.log(`[behavioral] ${turns.length} turns seeded for session: ${sessionId}`);
    res.json({ ok: true, count: turns.length });
  } catch (error) {
    console.error('[behavioral] Seed turns error:', error);
    res.status(500).json({ error: 'Seed turns failed' });
  }
});

// Force-kill a harness session's process (simulates idle timeout / process death)
app.post('/api/test/kill-session/:sessionId', (req: any, res: any) => {
  try {
    const { sessionId } = req.params;
    const harnessRuntime = (server as any).harnessRuntime;
    if (!harnessRuntime?.sessionManager) {
      res.status(500).json({ error: 'Harness not initialized' });
      return;
    }
    const sm = harnessRuntime.sessionManager;
    const sent = sm.signal(sessionId, 'SIGKILL');
    if (!sent) {
      res.status(404).json({ error: 'Session not found or process not alive' });
      return;
    }
    console.log(`[behavioral] Force-killed session process: ${sessionId}`);
    res.json({ ok: true });
  } catch (error) {
    console.error('[behavioral] Kill session error:', error);
    res.status(500).json({ error: 'Kill failed' });
  }
});

// Bulk-inject dummy harness events to simulate a long session.
// This pushes early events (like run:ready) outside the recovery window (last 50).
app.post('/api/test/inject-events/:sessionId', async (req: any, res: any) => {
  try {
    const { sessionId } = req.params;
    const { count, reply } = req.body as { count: number; reply?: boolean };
    if (!count || count < 1) {
      res.status(400).json({ error: 'count required (positive integer)' });
      return;
    }

    const { default: Database } = await import('better-sqlite3');
    const dbPath = path.join(TEST_HOME, '.lattice', 'session-info.db');
    if (!fs.existsSync(dbPath)) {
      res.status(500).json({ error: 'Database not available' });
      return;
    }
    const msgDb = new Database(dbPath);
    msgDb.pragma('busy_timeout = 10000');
    let nextSeq: number;
    try {
      // Find the current max seq for this session
      const maxRow = msgDb.prepare(
        'SELECT MAX(seq) as maxSeq FROM harness_events WHERE session_id = ?'
      ).get(sessionId) as { maxSeq: number | null } | undefined;
      nextSeq = (maxRow?.maxSeq ?? 0) + 1;

      const insertStmt = msgDb.prepare(
        'INSERT OR IGNORE INTO harness_events (session_id, seq, run_id, timestamp, type, data, meta) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );

      const insertMany = msgDb.transaction(() => {
        const now = Date.now();
        for (let i = 0; i < count; i++) {
          insertStmt.run(
            sessionId,
            nextSeq + i,
            'padding-run',
            now + i,
            reply ? 'content' : 'turn:end',
            JSON.stringify(reply ? {
              messageId: 'codex-long-reply',
              blocks: [{ type: 'text', text: `w${String(i).padStart(4, '0')}${i % 80 === 79 ? '\n\n' : ' '}` }],
            } : { reason: 'padding' }),
            null,
          );
        }
      });
      insertMany();
    } finally {
      msgDb.close();
    }

    console.log(`[behavioral] Injected ${count} padding events for session ${sessionId}`);
    res.json({ ok: true, count, startSeq: nextSeq });
  } catch (error) {
    console.error('[behavioral] Inject events error:', error);
    res.status(500).json({ error: 'Inject events failed' });
  }
});

// Destroy a session from the SessionManager's in-memory state.
// Simulates a server restart: the process is killed, the session is removed
// from memory, but the database (harness_events, conversations, segments)
// is preserved. The next /send will trigger the "Unknown session" auto-resume
// path, which must resolve the provider session ID from the DB.
app.post('/api/test/destroy-session/:sessionId', async (req: any, res: any) => {
  try {
    const { sessionId } = req.params;
    const harnessRuntime = (server as any).harnessRuntime;
    if (!harnessRuntime?.sessionManager) {
      res.status(500).json({ error: 'Harness not initialized' });
      return;
    }
    const sm = harnessRuntime.sessionManager;
    sm.destroy(sessionId);

    // Also clear from active conversation registry so the UI doesn't show stale state
    const registry = (server as any).activeConversationRegistry;
    if (registry?.remove) registry.remove(sessionId);

    console.log(`[behavioral] Destroyed session (simulated restart): ${sessionId}`);
    res.json({ ok: true });
  } catch (error) {
    console.error('[behavioral] Destroy session error:', error);
    res.status(500).json({ error: 'Destroy failed' });
  }
});

await server.start();

// Verify harness initialized
const harnessRuntime = (server as any).harnessRuntime;
if (!harnessRuntime) {
  console.error('[behavioral] ERROR: Harness not initialized');
  process.exit(1);
}

// Pin adapter — replaces daemon/SDK routing; cassette-swap stashes/restores this.
const adapter = process.env.TEST_AGENTS === 'puppets' ? new PuppetAdapter() : new ScenarioProcessAdapter();
(harnessRuntime.sessionManager as any).adapter = adapter;
console.log(`[behavioral] ${adapter.constructor.name} installed as session manager adapter`);

// SPA catch-all
const routerStack = (app as any)._router?.stack;
if (routerStack) {
  for (let i = routerStack.length - 1; i >= 0; i--) {
    const layer = routerStack[i];
    if (layer.route && layer.route.path === '*' && layer.route.methods.get) {
      routerStack.splice(i, 1);
      break;
    }
  }
}
app.get('*', (_req: any, res: any) => res.sendFile(indexPath));

console.log(`[behavioral] Test server running on http://127.0.0.1:${TEST_PORT}`);

// Graceful shutdown
const shutdown = async () => {
  console.log('[behavioral] Shutting down...');
  await server.stop();
  await daemon.stop();
  fs.rmSync(TEST_HOME, { recursive: true, force: true });
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
// Started by a check with a channel to it: stop when that process ends, even if it was killed.
process.on('disconnect', shutdown);
