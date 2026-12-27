import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '@liggi/agent-ui-harness/protocol';
import { meantBy, type Gesture } from '../../src/utils/work-gestures';
import { lastGesture } from '../../src/web/chat/components/Visualiser/Scenes/activity';
import { createCompany, EDGE, type Company, type Handwork, type Member } from '../../src/web/chat/components/Visualiser/Together/company';
import { wouldOverlap } from '../../src/web/chat/components/Visualiser/Deskwork/places';
import { groundFor } from '../../src/web/chat/components/Visualiser/Walking/ground';

const bash = (command: string) => meantBy('Bash', { command });
const OPENED = 'Opened #412: check the tide tables';

describe('what a step shows in the hands', () => {
  it('knows a search of the web, of Slack and a look through a pull request', () => {
    expect([
      meantBy('WebSearch', { query: 'winter sailings' }),
      meantBy('mcp__codex_apps__search_service.web_run', { system2_search_query: [{ q: 'sailings' }] }),
      meantBy('mcp__slack__conversations_search_messages', { search_query: 'ferry' }),
      meantBy('mcp__claude_ai_Slack__slack_search_public_and_private', { query: 'ferry' }),
      bash('gh pr diff 28 | head -400'),
      bash('cd atlas && timeout 60 gh pr diff 28 -R tide/atlas > /tmp/28.diff'),
      bash('gh api repos/tide/atlas/pulls/28/files --paginate'),
      bash('gh api -X GET repos/tide/atlas/pulls/28/files -f per_page=100'),
    ]).toEqual(['web', 'web', 'slack', 'slack', 'pr', 'pr', 'pr', 'pr']);
  });

  it('leaves everything that only looks like one alone', () => {
    const others = [
      meantBy('WebFetch', { url: 'https://example.com' }),
      meantBy('mcp__codex_apps__search_service.web_run', { open: [{ ref_id: 'a' }] }),
      meantBy('Grep', { pattern: 'gh pr diff' }),
      ...['slack_send_message', 'slack_read_thread', 'slack_read_channel', 'slack_search_users', 'slack_search_channels', 'slack_search_emojis'].map((tool) => meantBy(`mcp__claude_ai_Slack__${tool}`, { query: 'a' })),
      ...['gh pr view 28', 'gh pr checks 28', 'gh pr merge 28', 'gh pr comment 28 -b "see gh pr diff 28"', 'gh pr review 28 --approve', 'gh pr diff 28 --name-only', 'gh pr diff --help', 'git diff main',
        'gh api repos/tide/atlas/pulls/28/comments', 'gh api repos/tide/atlas/pulls/28/files -f body=x', 'gh api --method POST repos/tide/atlas/pulls/28/files',
        'echo "gh pr diff 28"'].map(bash),
    ];
    expect(others.filter(Boolean)).toEqual([]);
  });
});

describe('lastGesture', () => {
  const event = (timestamp: number, type: string, block: unknown, parentToolUseId: string | null = null) => ({ type, timestamp, data: { blocks: [block], parentToolUseId } }) as unknown as SessionEvent;
  const use = (at: number, id: string, name: string, input: unknown, parent?: string) => event(at, 'content', { type: 'tool_use', id, name, input }, parent);
  const back = (at: number, id: string, content: string) => event(at, 'result', { type: 'tool_result', tool_use_id: id, content });

  it('is when a search began', () => {
    expect(lastGesture([use(5000, 'w', 'WebSearch', { query: 'tides' })], 4000)).toEqual({ kind: 'web', at: 5000 });
  });

  it('is nothing from before anybody watched, from a subagent, or from reading about it', () => {
    expect(lastGesture([use(5000, 'w', 'WebSearch', { query: 'tides' })], 5001)).toBeUndefined();
    expect(lastGesture([use(5000, 'w', 'WebSearch', { query: 'tides' }, 'a-subagent')], 0)).toBeUndefined();
    expect(lastGesture([use(5000, 'r', 'Read', { file_path: 'log.txt' }), back(5100, 'r', OPENED)], 0)).toBeUndefined();
  });
});

describe('seen at it', () => {
  const harbour = groundFor(false, false);
  const host: Member = { who: 0, place: 0, bearing: 'working' }, reader: Member = { who: 1, place: 1, bearing: 'working', activity: 'read' };
  const did = (kind: Gesture, at = 1, who = 1): Handwork => ({ who, kind, at });
  const live = { settled: false, still: false };
  const open = (members: Member[], done: Handwork[] = [], ground = harbour): Company => { const company = createCompany(ground); company.update(members, 0, true); company.handle(done, 0, { settled: true, still: false }); return company; };
  const doing = (company: Company, sec: number, who = 1) => company.parts(sec).find(({ id }) => id === who)?.doing?.kind;
  /** When each of these is first seen, in seconds, up to `until`. */
  const watch = (company: Company, from: number, until: number, who = 1): Map<string, number> => {
    const seen = new Map<string, number>();
    for (let sec = from; sec < until; sec += 1 / 12) { const kind = doing(company, sec, who); if (kind && !seen.has(kind)) seen.set(kind, sec); }
    return seen;
  };

  it('plays what is new, once, and nothing that was there when it opened', () => {
    const company = open([host, reader], [did('web', 5)]);
    expect(watch(company, 0.1, 12).has('web')).toBe(false);
    company.update([host, reader], 12, false);
    company.handle([did('slack', 9)], 12, live);
    const at = watch(company, 12, 27).get('slack')!;
    expect(at).toBeLessThan(20);
    company.handle([did('slack', 9)], 28, live);
    expect(watch(company, 28, 45).has('slack')).toBe(false);
  });

  it('sends a courier off after a handoff, which goes on when they are called away', () => {
    const over: Member = { ...host, place: EDGE };
    const company = open([host]);
    company.handle([did('handoff', 1, 0)], 0.1, live);
    const from = watch(company, 0.1, 1, 0).get('handoff')!;
    expect(company.flights(from + 1)).toEqual([]);
    company.parts(from + 1.5);
    company.update([over], from + 1.5, false);
    company.parts(from + 1.7);
    expect(doing(company, from + 1.7, 0)).not.toBe('handoff');
    expect(company.flights(from + 2)).toMatchObject([{ kind: 'handoff', early: expect.any(Number) as number }]);
    company.parts(from + 5);
    expect(company.flights(from + 5)).toEqual([]);
  });

  it('gives way to a question, stops with the turn, and still shows what was sent', () => {
    const company = open([host]);
    company.handle([did('web', 1, 0)], 0.1, live);
    expect(doing(company, 1, 0)).toBe('web');
    company.update([{ ...host, bearing: 'asking' }], 1.5, false);
    expect(doing(company, 1.7, 0)).toBeUndefined();
    const done = open([host, { ...reader, bearing: 'resting', activity: undefined }]);
    done.handle([did('pr')], 0.1, live);
    expect(watch(done, 0.1, 16).has('pr')).toBe(false);
    done.handle([did('reply', 2)], 16, live);
    expect(watch(done, 16, 26).has('reply')).toBe(true);
  });

  it('shows one search for many, with a stretch of the work between two', () => {
    const company = open([host, reader]);
    let last = -Infinity, times = 0, before = false;
    for (let sec = 0.1; sec < 40; sec += 1 / 12) {
      company.handle([did('web', Math.ceil(sec * 2))], sec, live);
      const is = doing(company, sec) === 'web';
      if (is && !before) { times++; expect(sec - last).toBeGreaterThan(9); last = sec; }
      before = is;
    }
    expect(times).toBeGreaterThan(1);
  });

  it('never has somebody at it anywhere but at their own place, with a full house about', () => {
    for (const moon of [false, true]) for (const phone of [false, true]) {
      const crew = Array.from({ length: 12 }, (_, i): Member => ({ who: i + 1, place: i + 1, bearing: 'working', activity: (['read', 'make', 'check', 'look'] as const)[i % 4] }));
      const people = [{ ...host, bearing: 'waiting' as const }, ...crew], ground = groundFor(moon, phone), company = open(people, [], ground);
      const kinds = ['web', 'slack', 'pr', 'handoff', 'reply'] as const, seen = new Set<string>();
      for (let sec = 0.1; sec < 45; sec += 1 / 6) {
        company.update(people, sec, false, sec > 20 ? [{ seq: 1, kind: 'report', who: 3 }] : []);
        company.handle(crew.map(({ who }) => did(kinds[(who + Math.floor(sec / 15)) % 5], 1 + Math.floor(sec / 15), who)), sec, live);
        for (const part of company.parts(sec)) if (kinds.some((kind) => kind === part.doing?.kind)) {
          seen.add(`${part.id} ${part.doing!.kind}`);
          expect(part.place).toBe(part.id);
          expect(part.step).toBeUndefined();
        }
      }
      expect(seen.size).toBeGreaterThan(24);
    }
  }, 60_000);

  it('has two that would be drawn over each other take turns, and both be seen', () => {
    const next = Array.from({ length: 11 }, (_, i) => i + 2).find((place) => wouldOverlap(harbour, 1, place))!;
    const company = open([host, reader, { ...reader, who: 2, place: next }]), seen = new Set<string>();
    company.handle([did('pr'), did('handoff', 1, 2)], 0.1, live);
    for (let sec = 0.1; sec < 20; sec += 1 / 12) {
      const pr = doing(company, sec) === 'pr', sent = doing(company, sec, 2) === 'handoff';
      expect(pr && sent).toBe(false);
      if (pr) seen.add('pr'); if (sent) seen.add('handoff');
    }
    expect(seen.size).toBe(2);
  });

  it('is a pose with nothing sent off in a picture that stays still', () => {
    const company = createCompany(harbour);
    company.update([host, reader], 0, true);
    company.handle([did('handoff')], 0, { settled: true, still: true });
    const { doing: posed } = company.parts(null).find(({ id }) => id === 1)!;
    expect(posed).toMatchObject({ kind: 'handoff' });
    expect(posed!.age).toBeLessThan(2.57);
    company.handle([], 0, { settled: true, still: true });
    expect(company.parts(null).find(({ id }) => id === 1)!.doing).toBeUndefined();
  });
});
