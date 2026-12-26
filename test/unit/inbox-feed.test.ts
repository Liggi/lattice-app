import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildInboxFeed, type InboxSources } from '../../src/services/sessions/inbox-feed';
import { assistantTextFromEvent, summarizeAssistantTurn } from '../../src/services/sessions/inbox-feed-sources';
import { InboxDismissalStore } from '../../src/services/sessions/inbox-dismissals';
import type { ProjectOpenThread, ProjectState } from '../../src/types/project-state';
import type { WorkerState } from '../../src/types/worker-events';

const NOW = Date.parse('2026-11-25T12:00:00Z');
const HOUR = 60 * 60_000;

function thread(seq: number, name: string, overrides: Partial<ProjectOpenThread> = {}): ProjectOpenThread {
  return {
    seq, text: name, name, label: `Pick a route for ${name}`, summary: null, evidence: [], owner: { kind: 'user' },
    nextAction: null, waitingOn: null, workers: [], events: [], updatedAt: NOW - HOUR, waitingSince: NOW - HOUR,
    ...overrides,
  } as ProjectOpenThread;
}

function project(open: ProjectOpenThread[]): ProjectState {
  return { open, closed: [], decisions: [] } as unknown as ProjectState;
}

function sources(overrides: Partial<InboxSources> = {}): InboxSources {
  return {
    now: NOW,
    conversations: [
      { conversationId: 'conv-p', title: 'Payments', pickedUpFrom: null, coordinator: true },
      { conversationId: 'conv-w', title: 'Fix webhook', pickedUpFrom: 'conv-p', coordinator: false },
      { conversationId: 'conv-s', title: 'Loose session', pickedUpFrom: null, coordinator: false },
    ],
    openDecision: () => null,
    project: (id) => (id === 'conv-p' ? project([]) : null),
    workers: () => [],
    failure: () => null,
    shipping: () => null,
    ...overrides,
  };
}

describe('buildInboxFeed', () => {
  it('lists an open card with its options, and nothing for the threads handed to the user without one', () => {
    const feed = buildInboxFeed(sources({
      project: () => project([thread(7, 'Webhook retries'), thread(8, 'Refund copy')]),
      openDecision: (id) => (id === 'conv-p' ? {
        asked: { id: 'd1', question: 'Retry 3 times or 5?', thread: 7, options: [
          { label: '3', consequence: 'Faster failure', recommended: true },
          { label: '5', consequence: '' },
        ] },
        seq: 10,
        shownAt: NOW - 5 * 60_000,
      } : null),
    }));
    expect(feed.items.map((item) => item.id)).toEqual(['decision:conv-p:d1']);
    expect(feed.items[0]).toMatchObject({
      kind: 'decision', glyph: 'decision', priority: true, projectTitle: 'Payments', title: 'Webhook retries', href: '/c/conv-p',
      action: { kind: 'decision', decisionId: 'd1', threadSeq: 7, options: [{ label: '3', description: 'Faster failure', recommended: true }, { label: '5' }] },
    });
  });

  it('lists no plain-text thread ask, however it waits, while cards and failing pull requests stay', () => {
    // 2026-11-28: a thread handed over with `session note --ask` showed as one button labelled "C", its mockups gone.
    const feed = buildInboxFeed(sources({
      project: (id) => (id === 'conv-p' ? project([
        thread(1, 'Stall layout', { ask: 'Three layouts. 1. Which one? Recommendation: C', waitingOn: { kind: 'decision', text: 'a layout' } }),
        thread(2, 'Blocking ask', { workers: ['conv-w'], waitingOn: { kind: 'decision', text: 'a call' } }),
        thread(3, 'Try it on your phone'),
      ]) : null),
      workers: () => [{ worker: 'conv-w', thread: 2, phase: 'working' } as WorkerState],
      shipping: (id) => (id === 'conv-p' ? { unread: [], items: [
        { key: 'o/r#5', title: 'Retry webhooks', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR, href: 'https://github.com/o/r/pull/5' },
      ] } : null),
      openDecision: (id) => (id === 'conv-q' ? {
        asked: { id: 'd2', question: 'Which address should the email come from?', requestKind: 'info', context: ['Signup emails go out next week'], options: [] },
        seq: 3,
        shownAt: NOW - 60_000,
      } : null),
      conversations: [
        { conversationId: 'conv-p', title: 'Payments', pickedUpFrom: null, coordinator: true },
        { conversationId: 'conv-q', title: 'Signup', pickedUpFrom: null, coordinator: true },
        { conversationId: 'conv-w', title: 'Fix webhook', pickedUpFrom: 'conv-p', coordinator: false },
        { conversationId: 'conv-s', title: 'Loose session', pickedUpFrom: null, coordinator: false },
      ],
    }));
    expect(feed.items.map((item) => item.kind).sort()).toEqual(['decision', 'failing-pr']);
    expect(feed.items.find((item) => item.kind === 'decision')).toMatchObject({
      id: 'decision:conv-q:d2', requestKind: 'info', action: { kind: 'decision', decisionId: 'd2', options: [] },
    });
  });

  it('lists a session whose own run failed or stopped retrying, with a retry action, under its project', () => {
    // No agent is awake to send a card about its own crashed turn, so the Inbox lists it.
    const feed = buildInboxFeed(sources({
      failure: (id) => (id === 'conv-w' ? { message: 'spawn ENOENT', at: NOW - 60_000, circuitBroken: true }
        : id === 'conv-s' ? { message: 'Usage limit reached', at: NOW - 2 * 60_000 } : null),
    }));
    expect(feed.items.map((item) => [item.id, item.priority, item.project?.name, item.reason, item.action])).toEqual([
      ['failed-run:conv-w', true, 'Payments', 'Stopped retrying after repeated failures', { kind: 'retry', errorMessage: 'spawn ENOENT', circuitBroken: true }],
      ['failed-run:conv-s', true, 'Loose session', 'Its last run failed', { kind: 'retry', errorMessage: 'Usage limit reached' }],
    ]);
    // The link opens the session that failed; its project is named alongside.
    expect(feed.items[0].href).toBe('/c/conv-w');
  });

  it('lists failing pull requests from the cached shipping read only', () => {
    const feed = buildInboxFeed(sources({
      shipping: (id) => (id === 'conv-p' ? { unread: [], items: [
        { key: 'o/r#5', title: 'Retry webhooks', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR, href: 'https://github.com/o/r/pull/5' },
        { key: 'o/r#6', title: 'Copy', stage: 'checks-passed', stageLabel: 'Checks passed, not reviewed', at: NOW },
      ] } : null),
    }));
    expect(feed.items).toEqual([expect.objectContaining({
      id: 'failing-pr:conv-p:o/r#5', kind: 'failing-pr', glyph: 'failed', priority: true, href: 'https://github.com/o/r/pull/5', action: { kind: 'open', label: 'Open PR' },
    })]);
  });

  it('carries a failing pull request\'s repo, number and failed checks, with none when the read had no names', () => {
    const feed = buildInboxFeed(sources({
      shipping: (id) => (id === 'conv-p' ? { unread: [], items: [
        { key: 'o/r#5', title: 'Retry webhooks', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR, href: 'https://github.com/o/r/pull/5', failedChecks: ['typecheck', 'e2e'] },
        { key: 'o/r#9', title: 'Older read', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - 2 * HOUR },
      ] } : null),
    }));
    expect(feed.items.map((item) => item.pr)).toEqual([
      { repo: 'r', number: 5, failedChecks: ['typecheck', 'e2e'] },
      { repo: 'r', number: 9, failedChecks: [] },
    ]);
  });

  it('lists a failing pull request two projects mention once', () => {
    const failing = { key: 'o/r#5', title: 'Retry webhooks', stage: 'checks-failing' as const, stageLabel: 'Checks failing', at: NOW - HOUR, href: 'https://github.com/o/r/pull/5' };
    const feed = buildInboxFeed(sources({
      conversations: [
        { conversationId: 'conv-p', title: 'Payments', pickedUpFrom: null, coordinator: true },
        { conversationId: 'conv-q', title: 'Billing', pickedUpFrom: null, coordinator: true },
      ],
      project: () => project([]),
      shipping: () => ({ unread: [], items: [failing] }),
    }));
    expect(feed.items.map((item) => item.id)).toEqual(['failing-pr:conv-p:o/r#5']);
    expect(feed.totalCount).toBe(1);
  });

  it('puts priority items first, newest first, then the rest newest first, and counts both', () => {
    const card = (id: string, ageHours: number) => ({
      asked: { id, question: `${id}?`, options: [{ label: 'A', consequence: 'a' }, { label: 'B', consequence: 'b' }] },
      seq: 1,
      shownAt: NOW - ageHours * HOUR,
    });
    const feed = buildInboxFeed(sources({
      conversations: [
        { conversationId: 'conv-a', title: 'Fresh', pickedUpFrom: null, coordinator: false },
        { conversationId: 'conv-b', title: 'Stale', pickedUpFrom: null, coordinator: false },
        { conversationId: 'conv-c', title: 'Staler', pickedUpFrom: null, coordinator: false },
        { conversationId: 'conv-s', title: 'Loose session', pickedUpFrom: null, coordinator: false },
      ],
      openDecision: (id) => (id === 'conv-a' ? card('Fresh', 1) : id === 'conv-b' ? card('Stale', 5 * 24) : id === 'conv-c' ? card('Staler', 6 * 24) : null),
    }));
    expect(feed.items.map((item) => item.title)).toEqual(['Fresh?', 'Stale?', 'Staler?']);
    expect(feed).toMatchObject({ priorityCount: 1, totalCount: 3, generatedAt: NOW });
  });

  it('leaves out what one session could not read and lists the rest', () => {
    const feed = buildInboxFeed(sources({
      openDecision: (id) => {
        if (id === 'conv-w') throw new Error('database is locked');
        return id === 'conv-s' ? { asked: { id: 'd1', question: 'Go?', options: [] }, seq: 1, shownAt: NOW } : null;
      },
    }));
    expect(feed.items.map((item) => item.id)).toEqual(['decision:conv-s:d1']);
  });

  it('forwards cold-read metadata on decisions and falls back to the asking turn\'s words when bare', () => {
    const rich = buildInboxFeed(sources({
      project: () => project([thread(7, 'Cutover')]),
      openDecision: (id) => (id === 'conv-p' ? {
        asked: {
          id: 'd-rich',
          question: 'Send Slack DM to Sam?',
          thread: 7,
          requestKind: 'go-ahead',
          priorityReason: 'Holding up release notes',
          context: ['Sam asked to be pinged before any Monday shift'],
          metrics: [{ label: 'Crisis refusal', value: '-2.1 pp', tone: 'worse' }],
          artifact: { kind: 'message', label: 'Draft', meta: 'Slack DM to Sam', body: 'Hey Sam', editable: true },
          ifUnanswered: 'Parks after 3h',
          options: [{ label: 'Send DM', consequence: 'Posts DM', recommended: true }, { label: 'Hold', consequence: 'Keeps schedule' }],
        },
        seq: 12,
        shownAt: NOW - 60_000,
      } : null),
    }));
    expect(rich.items[0]).toMatchObject({
      requestKind: 'go-ahead',
      priorityReason: 'Holding up release notes',
      context: ['Sam asked to be pinged before any Monday shift'],
      metrics: [{ label: 'Crisis refusal', value: '-2.1 pp', tone: 'worse' }],
      artifact: { kind: 'message', label: 'Draft', body: 'Hey Sam', editable: true },
      ifUnanswered: 'Parks after 3h',
      action: { canPark: true },
    });

    const bare = buildInboxFeed(sources({
      openDecision: (id) => (id === 'conv-s' ? {
        asked: {
          id: 'd-bare',
          question: 'Continue?',
          options: [{ label: 'Yes', consequence: 'Runs' }, { label: 'No', consequence: 'Stops' }],
        },
        seq: 44,
        shownAt: NOW - 60_000,
      } : null),
      decisionContext: (id, seq) => (id === 'conv-s' && seq === 44 ? 'Migrated 3 tables; 1 table needs lock.' : null),
    }));
    expect(bare.items[0].detail).toBe('Migrated 3 tables; 1 table needs lock.');
  });

  it('names each item\'s project and where it stands, as Jobs does, and a loose session as a session', () => {
    const state = {
      ...project([thread(7, 'Cutover [7]', { summary: 'Dry run passed on staging [12]', label: 'Waiting on your go' }), thread(9, 'Docs')]),
      outcome: 'Payments move to the new provider by Friday',
      rank: [9, 7],
      story: { text: 'Aim: move. Now: cutover is next. Next: docs.' },
    } as unknown as ProjectState;
    const feed = buildInboxFeed(sources({
      project: (id) => (id === 'conv-p' ? state : null),
      openDecision: (id) => (id === 'conv-p' ? {
        asked: { id: 'd1', question: 'Cut over tonight?', thread: 7, requestKind: 'go-ahead', options: [{ label: 'Go', consequence: 'Cuts over' }, { label: 'Wait', consequence: 'Waits' }] },
        seq: 10,
        shownAt: NOW - 60_000,
      } : id === 'conv-s' ? {
        asked: { id: 'd2', question: 'Keep the logs?', options: [] },
        seq: 3,
        shownAt: NOW - 2 * 60_000,
      } : null),
      shipping: (id) => (id === 'conv-p' ? { unread: [], items: [
        { key: 'o/r#5', title: 'Retry webhooks', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR },
      ] } : null),
    }));
    const byId = new Map(feed.items.map((item) => [item.id, item]));
    expect(byId.get('decision:conv-p:d1')).toMatchObject({
      project: { id: 'conv-p', name: 'Payments', kind: 'project' },
      projectContext: {
        id: 'conv-p', title: 'Payments', outcome: 'Payments move to the new provider by Friday', now: 'cutover is next.',
        thread: { seq: 7, name: 'Cutover', label: 'Waiting on your go', summary: 'Dry run passed on staging' },
      },
    });
    expect(byId.get('decision:conv-p:d1')?.projectContext?.track.map((step) => step.seq)).toEqual([9, 7]);
    // The thread's summary rides in the project context, not as the card's own detail.
    expect(byId.get('decision:conv-p:d1')?.detail).toBeNull();
    // A failing pull request belongs to its project, with no thread named.
    expect(byId.get('failing-pr:conv-p:o/r#5')).toMatchObject({ project: { id: 'conv-p', kind: 'project' }, projectContext: { id: 'conv-p', thread: null } });
    expect(byId.get('decision:conv-s:d2')).toMatchObject({ project: { id: 'conv-s', name: 'Loose session', kind: 'session' }, projectContext: null });
  });

  it('does not treat a reported idle worker as actively holding up an old card', () => {
    const feed = buildInboxFeed(sources({
      project: () => project([thread(2, 'Old finished ask', { workers: ['conv-w'] })]),
      workers: () => [{ worker: 'conv-w', thread: 2, phase: 'reported', workedSinceReport: false } as WorkerState],
      openDecision: (id) => (id === 'conv-p' ? {
        asked: { id: 'd3', question: 'Ship it?', thread: 2, options: [{ label: 'Ship', consequence: 'Ships' }, { label: 'Hold', consequence: 'Waits' }] },
        seq: 4,
        shownAt: NOW - 3 * 24 * HOUR,
      } : null),
    }));
    expect(feed.items[0]).toMatchObject({ priority: false, reason: 'Asks you to decide' });
  });

  it('demotes failing pull requests referenced only by parked or closed threads out of Priority', () => {
    const feed = buildInboxFeed(sources({
      project: () => ({
        open: [
          thread(1, 'Parked cleanup', { summary: 'Tracked in #5', parked: { at: NOW, reason: 'later', by: 'user' } }),
          thread(2, 'Active fix', { summary: 'PR #6 fixes regression' }),
        ],
        closed: [],
        decisions: [],
      } as unknown as ProjectState),
      shipping: (id) => (id === 'conv-p' ? {
        unread: [],
        items: [
          { key: 'o/r#5', title: 'Old parked PR', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR, failedChecks: ['test'] },
          { key: 'o/r#6', title: 'Active PR', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - 2 * HOUR, failedChecks: ['lint'] },
        ],
      } : null),
    }));
    const byId = Object.fromEntries(feed.items.map((item) => [item.id, item]));
    expect(byId['failing-pr:conv-p:o/r#5'].priority).toBe(false);
    expect(byId['failing-pr:conv-p:o/r#6'].priority).toBe(true);
  });

  it('hides dismissed alert items until their signature changes', () => {
    const dismissed = new Map<string, string>([['failing-pr:conv-p:o/r#5', 'pr:lint,test']]);
    const sameChecks = buildInboxFeed(sources({
      shipping: (id) => (id === 'conv-p' ? {
        unread: [],
        items: [{ key: 'o/r#5', title: 'Retry', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR, failedChecks: ['test', 'lint'] }],
      } : null),
      isDismissed: (id, sig) => dismissed.get(id) === sig,
    }));
    expect(sameChecks.items).toEqual([]);

    const newCheck = buildInboxFeed(sources({
      shipping: (id) => (id === 'conv-p' ? {
        unread: [],
        items: [{ key: 'o/r#5', title: 'Retry', stage: 'checks-failing', stageLabel: 'Checks failing', at: NOW - HOUR, failedChecks: ['test', 'lint', 'e2e'] }],
      } : null),
      isDismissed: (id, sig) => dismissed.get(id) === sig,
    }));
    expect(newCheck.items.map((item) => item.id)).toEqual(['failing-pr:conv-p:o/r#5']);

    const quiet = new Map<string, string>([['failed-run:conv-s', `run:${NOW - HOUR}:boom`]]);
    const sameFailure = buildInboxFeed(sources({ failure: (id) => (id === 'conv-s' ? { message: 'boom', at: NOW - HOUR } : null), isDismissed: (id, sig) => quiet.get(id) === sig }));
    expect(sameFailure.items).toEqual([]);
    const freshFailure = buildInboxFeed(sources({ failure: (id) => (id === 'conv-s' ? { message: 'boom', at: NOW } : null), isDismissed: (id, sig) => quiet.get(id) === sig }));
    expect(freshFailure.items.map((item) => item.id)).toEqual(['failed-run:conv-s']);
  });

  it('demotes decision cards older than 24h out of Priority unless holding up an active worker', () => {
    const oldCard = (id: string, threadSeq?: number) => ({
      asked: {
        id,
        question: 'Ship it?',
        ...(threadSeq !== undefined ? { thread: threadSeq } : {}),
        options: [{ label: 'Yes', consequence: 'Ships' }, { label: 'No', consequence: 'Holds' }],
      },
      seq: 20,
      shownAt: NOW - 25 * HOUR,
    });
    const demoted = buildInboxFeed(sources({
      project: () => project([thread(7, 'Release')]),
      openDecision: (id) => (id === 'conv-p' ? oldCard('d-old', 7) : null),
    }));
    expect(demoted.items[0].priority).toBe(false);

    const blocking = buildInboxFeed(sources({
      project: () => project([thread(7, 'Release', { workers: ['conv-w'] })]),
      workers: () => [{ worker: 'conv-w', thread: 7, phase: 'working' } as WorkerState],
      openDecision: (id) => (id === 'conv-p' ? oldCard('d-hold', 7) : null),
    }));
    expect(blocking.items[0]).toMatchObject({ priority: true, priorityReason: 'Holding up a worker' });
  });
});

describe('assistantTextFromEvent', () => {
  it('extracts text from blocks[], content[], and plain text payloads while skipping non-text blocks', () => {
    expect(assistantTextFromEvent({
      blocks: [
        { type: 'thinking', text: 'internal' },
        { type: 'text', text: 'First paragraph.' },
        { type: 'tool_use', name: 'bash' },
        { type: 'text', text: 'Second paragraph.' },
      ],
    })).toBe('First paragraph.\nSecond paragraph.');
    expect(assistantTextFromEvent({ role: 'user', text: 'ignored' })).toBe('');
    expect(assistantTextFromEvent({ content: [{ type: 'text', text: 'From content array' }] })).toBe('From content array');
  });
});

describe('summarizeAssistantTurn', () => {
  it('ends a long excerpt at a sentence, not partway through a word', () => {
    const long = `Raahil's holder finished at 13:53 and freed the shared dev slot, so we launched the copy holder for Arm 2. ${'It stopped at its pre-GPU safety check because a stale dev model record still points at the old version. '.repeat(3)}`;
    const out = summarizeAssistantTurn(long)!;
    expect(out.length).toBeLessThanOrEqual(320);
    expect(out.endsWith('.')).toBe(true);
    expect(long.startsWith(out)).toBe(true);
  });

  it('leaves out a quiet turn’s marker after the words', () => {
    expect(summarizeAssistantTurn('The test is carrying on.\n\nNO_REPLY')).toBe('The test is carrying on.');
  });
});

describe('InboxDismissalStore', () => {
  it('persists dismissals by signature and supports restore', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-dismiss-'));
    try {
      const file = path.join(dir, 'dismissals.json');
      const store = new InboxDismissalStore(file);
      store.dismiss('failing-pr:c:o/r#5', 'pr:test', NOW);
      expect(store.isDismissed('failing-pr:c:o/r#5', 'pr:test')).toBe(true);
      expect(store.isDismissed('failing-pr:c:o/r#5', 'pr:lint,test')).toBe(false);

      // Fresh instance reads persisted JSON from disk.
      const reloaded = new InboxDismissalStore(file);
      expect(reloaded.isDismissed('failing-pr:c:o/r#5', 'pr:test')).toBe(true);
      expect(reloaded.restore('failing-pr:c:o/r#5')).toBe(true);
      expect(reloaded.isDismissed('failing-pr:c:o/r#5', 'pr:test')).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
