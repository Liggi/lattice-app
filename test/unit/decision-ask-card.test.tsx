// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

function renderCard(asked: DecisionAskedData, now?: Partial<DecisionState>) {
  const state: DecisionState = { asked, answer: null, read: false, replaced: false, settled: false, latest: true, dismissed: false, withdrawn: null, actionRan: false, held: null, ...now };
  render(
    <DecisionsProvider sessionId="conv-a" decisions={{ byId: new Map([[asked.id, state]]), withdrawnAnswers: new Set() }}>
      <DecisionAskCard decision={asked} />
    </DecisionsProvider>,
  );
}

describe('DecisionAskCard', () => {
  it.each([{ holdsTurn: true }, { requestKind: 'info' as const }])('leaves free text to the chat composer for %o', (source) => {
    renderCard({ id: 'd-info', question: 'Did it save?', detail: 'Check the callback URL', options: [], ...source });
    expect(screen.getByText('Did it save?')).toBeTruthy();
    expect(screen.getByText('Check the callback URL')).toBeTruthy();
    expect(screen.getByText('Type your answer in the reply box')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('decision-card-send')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the question' }));
    expect(calls.map(call => call.url)).toEqual(['/api/harness/conv-a/decisions/d-info/dismiss']);
  });

  it('keeps a card with options as one tap per option, with the own-words toggle', async () => {
    renderCard({ id: 'd-pick', question: 'Ship tonight?', options: [{ label: 'Ship', consequence: 'Ships' }, { label: 'Hold', consequence: 'Waits' }] });
    expect(screen.getAllByTestId('decision-card-option')).toHaveLength(2);
    expect(screen.queryByLabelText('Your answer')).toBeNull();
    expect(screen.getByTestId('decision-card-own-words')).toBeTruthy();
    fireEvent.click(screen.getAllByTestId('decision-card-option')[0]);
    await waitFor(() => expect(calls[0]?.body).toEqual({ answer: 'Ship' }));
  });

  const pictured = (extra?: Partial<DecisionAskedData>): DecisionAskedData => ({
    id: 'd-look', question: 'Which cover?', context: ['The map goes to print next.'], options: [{ label: 'Plain', consequence: 'Prints plain' }, { label: 'Photo', consequence: 'Prints the photo' }],
    artifact: { kind: 'image', label: 'Covers', images: [{ src: '/api/images?path=/tmp/plain.png', caption: 'Plain cover' }, { src: '/api/images?path=/tmp/photo.png', caption: 'Photo cover' }] }, ...extra,
  });

  it('shows the pictures and context with the options, enlarges the last one, and still takes the answer', async () => {
    renderCard(pictured());
    const card = screen.getByTestId('decision-card');
    expect(within(card).getByText('The map goes to print next.')).toBeTruthy();
    expect(within(card).getByText('Plain cover').tagName).toBe('FIGCAPTION');
    fireEvent.click(within(card).getByRole('button', { name: 'Open Photo cover (2 of 2)' }));
    expect(document.querySelector('[data-image-viewer-position]')!.textContent).toBe('2 of 2');
    // Escape is the viewer's: a scene would put its conversation away on it.
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard);
    fireEvent.keyDown(card, { key: 'Escape' });
    document.body.removeEventListener('keydown', heard);
    expect(document.querySelector('[data-image-viewer]')).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    fireEvent.click(within(card).getAllByTestId('decision-card-option')[1]);
    await waitFor(() => expect(calls[0]?.body).toEqual({ answer: 'Photo' }));
  });

  it.each([
    ['text alone', { artifact: undefined }],
    ['a draft', { artifact: { kind: 'message' as const, label: 'Draft', body: 'Dear printer' } }],
  ])('leaves a card asked with %s as it was', (_name, extra) => {
    renderCard(pictured(extra));
    expect(screen.queryByTestId('inbox-artifact')).toBeNull();
    expect(screen.queryByText('The map goes to print next.')).toBeNull();
    expect(screen.getAllByTestId('decision-card-option')).toHaveLength(2);
  });

  it('puts the pictures away once it is answered', () => {
    renderCard(pictured(), { answer: 'Photo' });
    expect(screen.getByTestId('decision-card-answered')).toBeTruthy();
    expect(screen.queryByTestId('inbox-artifact-images')).toBeNull();
  });

  it('keeps half-written words for when the reader comes back to it', () => {
    const asked = { id: 'd-words', question: 'Ship tonight?', options: [{ label: 'Ship', consequence: 'Ships' }] };
    renderCard(asked);
    fireEvent.click(screen.getByTestId('decision-card-own-words'));
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Only the pier' } });
    cleanup();
    renderCard(asked);
    expect((screen.getByLabelText('Your answer') as HTMLTextAreaElement).value).toBe('Only the pier');
  });
});
