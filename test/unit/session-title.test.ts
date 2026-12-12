/**
 * Jobs and Inbox name a session as the sidebar does, and never by a bare
 * link: a session started by pasting a Lattice URL has no name yet, and its
 * job says so rather than showing the URL.
 */

import { describe, expect, it } from 'vitest';
import { isBareLink, linkLabel, requestTopic, sessionTitle } from '../../src/types/session-title';
import { resolversFrom } from '../../src/services/sessions/job-registry';

const pasted = 'https://lattice.example.ts.net:8458/c/conv-Example00001\n\ncan you pick this up';

describe('sessionTitle', () => {
  it('takes the first readable name, in the sidebar order', () => {
    expect(sessionTitle({ customName: ' ', projectName: 'Lattice', mission: 'Ship it', initialPrompt: 'hello' })).toBe('Lattice');
    expect(sessionTitle({ purpose: 'Fix the scan names', initialPrompt: pasted })).toBe('Fix the scan names');
  });

  it('titles an unnamed session by the topic of its request, never the raw text or a pasted link', () => {
    expect(sessionTitle({ initialPrompt: 'Check the nightly sweep\nmore' })).toBe('Check the nightly sweep');
    expect(sessionTitle({ initialPrompt: pasted })).toBe('Linked session');
    expect(sessionTitle({ initialPrompt: 'hi' })).toBeNull();
    expect(sessionTitle({ customName: 'https://github.com/org/repo/pull/12' })).toBeNull();
    expect(sessionTitle({ initialPrompt: 'hello', topic: 'Retry policy for uploads' })).toBe('Retry policy for uploads');
  });

  it('skips a shared opener so two requests get their own topics', () => {
    const opener = 'Hey, can you help me with something? ';
    expect(requestTopic(`${opener}The archive upload stalled halfway on Tuesday and never resumed.`)).toBe('Archive upload stalled halfway on Tuesday and never resumed');
    expect(requestTopic(`${opener}Our pricing page shows the old annual discount on mobile Safari only.`)).toBe('Our pricing page shows the old annual discount');
    expect(requestTopic('I was wondering if you could help me. The sidebar jumps when I scroll.')).toBe('Sidebar jumps when I scroll');
    expect(requestTopic('quick question: what is our Redis eviction policy?')).toBe('Our Redis eviction policy');
    expect(requestTopic('can you pick this up')).toBeNull();
    expect(requestTopic('Thanks!')).toBeNull();
  });

  it('keeps the subject of a short request and of a wordy one', () => {
    expect(['Fix login', 'Fix search', 'Check backups', 'Review onboarding'].map(requestTopic)).toEqual(['Fix login', 'Fix search', 'Check backups', 'Review onboarding']);
    expect(requestTopic("Can you check if there's a way to make the calendar show weekends?")).toBe('Make the calendar show weekends');
    expect(requestTopic("Can you check if there's a way to make the home screen less busy?")).toBe('Make the home screen less busy');
    expect(requestTopic("I'm not sure what the best approach is, but the CSV export drops the timezone.")).toBe('CSV export drops the timezone');
    expect(requestTopic('Thread pool exhaustion under load')).toBe('Thread pool exhaustion under load');
  });

  it('names a link-only request by the kind of page and what the link says, never the URL or an identifier', () => {
    const at = new Date(2026, 11, 12, 14, 33).getTime();
    expect(linkLabel('https://example.slack.com/archives/C1/p2')).toBe('Slack thread');
    expect(linkLabel('https://example.slack.com/archives/C1/p2', at)).toBe('Slack thread, 12 Dec 14:33');
    expect(linkLabel(`https://example.slack.com/archives/C1/p${at / 1000}000123`)).toBe('Slack thread from 12 Dec 14:33');
    expect(linkLabel('https://github.com/acme/web-app/pull/3195', at)).toBe('Pull request web-app #3195');
    expect(linkLabel('https://www.notion.so/acme/Q3-pricing-plan-0f1e2d3c4b5a69788796a5b4c3d2e1f0')).toBe('Notion page: Q3 pricing plan');
    expect(linkLabel('https://linear.app/acme/issue/ENG-12/login-times-out')).toBe('Login times out (ENG-12)');
    expect(linkLabel('see https://docs.example.com/guides/rate-limits')).toBe('Rate limits (docs.example.com)');
    expect(linkLabel('https://example.com/a/8f3e2a1b9c7d', at)).toBe('Link to example.com, 12 Dec 14:33');
    expect(linkLabel('no link here')).toBeNull();
  });

  it('counts only text that is nothing but a link as bare', () => {
    expect(isBareLink('https://example.com/a?b=c')).toBe(true);
    expect(isBareLink('<https://example.com>')).toBe(true);
    expect(isBareLink('www.example.com/x')).toBe(true);
    expect(isBareLink('See https://example.com for the run')).toBe(false);
    expect(isBareLink('Accuracy checks')).toBe(false);
  });
});

describe('resolversFrom', () => {
  const resolvers = (initialPrompt: string, purpose?: string) => resolversFrom({
    conversations: new Map([['conv-s', { initialPrompt, coordinator: false }]]),
    info: new Map(),
    insights: new Map(purpose ? [['conv-s', { purpose }]] : []),
    taskAt: () => null,
  });

  it('names a session started from a pasted link by the kind of link, not the URL', () => {
    expect(resolvers(pasted).resolveProject('conv-s')).toEqual({ id: 'conv-s', name: 'Linked session', kind: 'session' });
  });

  it('names a session once it has a readable name', () => {
    expect(resolvers(pasted, 'Accuracy checks on two monitors').resolveProject('conv-s'))
      .toEqual({ id: 'conv-s', name: 'Accuracy checks on two monitors', kind: 'session' });
  });
});
