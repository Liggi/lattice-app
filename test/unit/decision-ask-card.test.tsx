// @vitest-environment happy-dom

/**
 * The in-chat card for a `lattice ask`. An open-ended card (`--kind info` or
 * `access`, no options) shows its answer box at once, with no empty options
 * list and no "own words" toggle to find first.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DecisionAskedData, DecisionState } from '../../src/types/decisions.js';

const { DecisionAskCard, DecisionsProvider } = await import('../../src/web/chat/components/Decision/DecisionAskCard.js');

let calls: Array<{ url: string; body: unknown }>;
beforeEach(() => {
  calls = [];
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderCard(asked: DecisionAskedData) {
  const state: DecisionState = { asked, answer: null, read: false, replaced: false, settled: false, latest: true, dismissed: false, withdrawn: null, actionRan: false, held: null };
  render(
    <DecisionsProvider sessionId="conv-a" decisions={{ byId: new Map([[asked.id, state]]), withdrawnAnswers: new Set() }}>
      <DecisionAskCard decision={asked} />
    </DecisionsProvider>,
  );
}

describe('DecisionAskCard', () => {
  it('shows an open-ended card as the question and an answer box, and sends the words typed', async () => {
    renderCard({ id: 'd-info', question: 'Which address should signup email come from?', options: [], requestKind: 'info' });
    expect(screen.getByText('Which address should signup email come from?')).toBeTruthy();
    expect(screen.queryAllByTestId('decision-card-option')).toHaveLength(0);
    expect(screen.queryByTestId('decision-card-own-words')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    const send = screen.getByTestId('decision-card-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'hello@example.com' } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(calls[0]).toEqual({ url: '/api/harness/conv-a/decisions/d-info/answer', body: { answer: 'hello@example.com' } }));
    expect(screen.getByRole('button', { name: 'Dismiss the question' })).toBeTruthy();
  });

  it('keeps a card with options as one tap per option, with the own-words toggle', async () => {
    renderCard({ id: 'd-pick', question: 'Ship tonight?', options: [{ label: 'Ship', consequence: 'Ships' }, { label: 'Hold', consequence: 'Waits' }] });
    expect(screen.getAllByTestId('decision-card-option')).toHaveLength(2);
    expect(screen.queryByLabelText('Your answer')).toBeNull();
    expect(screen.getByTestId('decision-card-own-words')).toBeTruthy();
    fireEvent.click(screen.getAllByTestId('decision-card-option')[0]);
    await waitFor(() => expect(calls[0]?.body).toEqual({ answer: 'Ship' }));
  });
});
