// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Place } from '../../src/web/chat/components/Landscape/art/types';
import { HomePage } from '../../src/web/chat/components/Home/HomePage';
import { StartStrip } from '../../src/web/chat/components/Landscape/strips/StartStrip';

const activity = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const plugins = vi.hoisted(() => ({ pages: new Map<string, unknown>() }));
const canvas = vi.hoisted(() => ({ onPick: (_place: Place): void => {}, onReady: undefined as (() => void) | undefined }));
vi.mock('../../src/web/chat/navigation/useWayBack', () => ({ useVisited: () => [] }));
vi.mock('../../src/web/chat/components/Home/useActivity', () => ({ useActivity: () => activity.value }));
vi.mock('../../src/web/chat/plugins/PluginsContext', async (original) => ({ ...await original<object>(), usePlugins: () => plugins }));
vi.mock('../../src/web/chat/components/Landscape/LandscapeCanvas', () => ({
  LandscapeCanvas: ({ onPick, onReady }: typeof canvas) => {
    // While Home changes landscape, the next one waits beneath the one on show.
    if (onReady) canvas.onReady = onReady;
    else canvas.onPick = onPick;
    return null;
  },
}));

const Where = () => { const { pathname, search } = useLocation(); return <output>{pathname + search}</output>; };
const show = () => render(<MemoryRouter><HomePage sidebarOpen onToggleSidebar={() => {}} /><Where /></MemoryRouter>);
// Labels stay out of the accessibility tree until they are laid out, which needs a real browser.
const labels = () => screen.getAllByTestId(/^home-(today|projects|sessions|inbox|jobs)$/).map((el) => [el.getAttribute('aria-label'), el.getAttribute('href')]);

beforeEach(() => {
  plugins.pages = new Map([['/p/commitments', {}]]);
  activity.value = { totals: { projects: 5, sessions: 0, jobs: 2, inbox: 4 }, lost: [], ready: true, retry: vi.fn() };
});
afterEach(cleanup);

it('names each place with its total and links it to the page the sidebar opens', () => {
  show();
  expect(labels()).toEqual([
    ['Today', '/p/commitments'],
    ['Projects, 5', '/new?coordinator=1&mode=bypassPermissions'],
    ['Sessions, 0', '/new?provider=claude&mode=bypassPermissions'],
    ['Priority inbox, 4', '/inbox'],
    ['Jobs, 2', '/running'],
  ]);
});

it('leaves Today out, artwork too, when no plugin has a page for it', () => {
  plugins.pages = new Map();
  show();
  expect(screen.queryByTestId('home-today')).toBeNull();
  act(() => canvas.onPick('today'));
  expect(screen.getByRole('status', { hidden: true }).textContent).toBe('/');
  act(() => canvas.onPick('jobs'));
  expect(screen.getByRole('status', { hidden: true }).textContent).toBe('/running');
});

it('says which totals it could not read, apart from none, and offers to try again', () => {
  const retry = vi.fn();
  activity.value = { totals: { projects: 5, sessions: 0, jobs: null, inbox: null }, lost: ['jobs', 'inbox'], ready: true, retry };
  show();
  expect(labels().map(([name]) => name)).toEqual(['Today', 'Projects, 5', 'Sessions, 0', 'Priority inbox, total unavailable', 'Jobs, total unavailable']);
  expect(screen.getByText(/The Jobs and Priority inbox totals can’t be read/)).toBeTruthy();
  fireEvent.click(screen.getByText('Try again'));
  expect(retry).toHaveBeenCalledOnce();
});

it('keeps its landscape until the one chosen has its picture, and remembers the choice', () => {
  const { container } = show();
  const shown = () => container.querySelector('[data-scene]')?.getAttribute('data-scene');
  fireEvent.click(screen.getByLabelText('Landscape, time, weather and the last train'));
  fireEvent.click(screen.getByRole('button', { name: 'Moon' }));
  expect([shown(), localStorage.getItem('lattice:home-landscape')]).toEqual(['home', '"moon"']);
  act(() => canvas.onReady?.());
  expect(shown()).toBe('moon');
  expect(labels().map(([, to]) => to)).toEqual(['/p/commitments', '/new?coordinator=1&mode=bypassPermissions', '/new?provider=claude&mode=bypassPermissions', '/inbox', '/running']);
  cleanup();
  expect(show().container.querySelector('[data-scene]')?.getAttribute('data-scene')).toBe('moon');
});

it.each(['project', 'session'] as const)('leads back to Home from the picture on a new %s', (kind) => {
  render(<MemoryRouter initialEntries={['/new']}><StartStrip kind={kind} /><Where /></MemoryRouter>);
  fireEvent.click(screen.getByRole('link', { name: 'Home' }));
  expect(screen.getByRole('status').textContent).toBe('/');
});
