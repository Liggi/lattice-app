// @vitest-environment happy-dom

/**
 * Settings → System → Plugins: installed plugins with a switch each. A switch
 * saves at once through `PUT /api/plugins/enabled`, the row says a restart is
 * needed until the server has loaded or unloaded it, and a failed save puts
 * the switch back with the reason.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../src/web/chat/plugins/PluginsContext', () => ({ usePlugins: () => ({ webErrors: new Map() }) }));

const { PluginsSettingsSection } = await import('../../src/web/chat/plugins/PluginsSettingsSection');
type Entry = import('../../src/web/chat/plugins/PluginsSettingsSection').PluginCatalogEntry;

const loaded: Entry = { name: 'notes-plugin', id: 'notes', version: '1.2.0', description: 'Notes', installed: true, enabled: true, loaded: true };
const off: Entry = { name: 'feed-plugin', id: 'feed', version: '0.1.0', description: 'A feed', installed: true, enabled: false, loaded: false };

function serve(catalog: Entry[], put: (body: { name: string; enabled: boolean }) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/plugins') return Response.json({ plugins: [], catalog });
    return put(JSON.parse(String(init?.body)) as { name: string; enabled: boolean });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function rows() {
  render(<PluginsSettingsSection />);
  await waitFor(() => expect(screen.getAllByTestId('plugins-settings-row')).toHaveLength(2));
  const [notes, feed] = screen.getAllByTestId('plugins-settings-row');
  return { notes, feed };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Plugins in Settings', () => {
  it('shows installed plugins that are off beside the ones running', async () => {
    serve([loaded, off], () => Response.json({}));
    const { notes, feed } = await rows();
    expect(within(notes).getByRole('switch').getAttribute('aria-checked')).toBe('true');
    expect(within(feed).getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(within(feed).getByText('0.1.0')).toBeTruthy();
    expect(screen.queryByTestId('plugins-settings-restart')).toBeNull();
  });

  it('turns one on with only its name and state, then says Lattice must restart to load it', async () => {
    const fetchMock = serve([loaded, off], (body) => Response.json({ catalog: [loaded, { ...off, enabled: body.enabled }] }));
    const { feed } = await rows();
    fireEvent.click(within(feed).getByRole('switch'));
    await waitFor(() => expect(within(feed).getByTestId('plugins-settings-restart').textContent).toBe('Restart Lattice to load'));
    expect(within(feed).getByRole('switch').getAttribute('aria-checked')).toBe('true');
    const put = fetchMock.mock.calls.find(([url]) => url === '/api/plugins/enabled');
    expect(put?.[1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ name: 'feed-plugin', enabled: true }) });
  });

  it('turns a running one off and says Lattice must restart to unload it', async () => {
    serve([loaded, off], () => Response.json({ catalog: [{ ...loaded, enabled: false }, off] }));
    const { notes } = await rows();
    fireEvent.click(within(notes).getByRole('switch'));
    await waitFor(() => expect(within(notes).getByTestId('plugins-settings-restart').textContent).toBe('Restart Lattice to unload'));
  });

  it('puts the switch back and says why when the save fails', async () => {
    serve([loaded, off], () => Response.json({ error: 'disk full' }, { status: 500 }));
    const { feed } = await rows();
    fireEvent.click(within(feed).getByRole('switch'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not enable feed-plugin: disk full'));
    expect(within(feed).getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByTestId('plugins-settings-restart')).toBeNull();
  });
});
