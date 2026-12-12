// @vitest-environment happy-dom

/**
 * Settings is a page at /settings/:section. General's defaults save as they
 * change, with no Save button: the model on pick, the launch folder on blur
 * or Enter once the folder is found, and an inline error when it is not.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({
  getConfig: vi.fn(),
  updateConfig: vi.fn(),
  listDirectory: vi.fn(),
}));
const setServerConfig = vi.hoisted(() => vi.fn());

vi.mock('../../src/web/chat/services/api', () => ({ api }));
vi.mock('../../src/web/chat/contexts/PreferencesContext', () => ({
  usePreferencesContext: () => ({ setServerConfig, serverConfig: null, features: {}, setFeaturesFrom: vi.fn() }),
}));
vi.mock('../../src/web/chat/hooks/useClaudeModels', () => ({
  useClaudeModels: () => ({ models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }, { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' }, { id: 'claude-opus-4-8', label: 'Opus 4.8', other: true }], cliDefaultModel: null, note: null }),
}));
vi.mock('../../src/web/chat/hooks/useInklingStatus', () => ({
  useInklingStatus: () => ({ data: { installed: true, serverReachable: true, baseUrl: 'http://127.0.0.1:8670' } }),
}));
vi.mock('../../src/web/chat/components/Settings/NotificationsSettingsSection', () => ({ NotificationsSettingsSection: () => null }));

const { GeneralSection } = await import('../../src/web/chat/components/Settings/GeneralSection');
const { isSettingsSection, MOVED_SECTIONS, settingsPath } = await import('../../src/web/chat/components/Settings/settings-route');
const { ClaudeEndpointsList } = await import('../../src/web/chat/components/Settings/EndpointsSection');
const { SecretKeyRow } = await import('../../src/web/chat/components/Settings/SecretKeyRow');

beforeEach(() => {
  api.getConfig.mockResolvedValue({ server: { defaultModel: '', defaultWorkingDirectory: '~/src' } });
  api.updateConfig.mockImplementation(async (update: { server: object }) => ({ server: { ...update.server } }));
  api.listDirectory.mockResolvedValue({ entries: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function renderGeneral() {
  render(<GeneralSection />);
  const folder = screen.getByTestId('settings-launch-folder') as HTMLInputElement;
  await waitFor(() => expect(folder.value).toBe('~/src'));
  return { folder, model: screen.getByTestId('settings-default-model') };
}

describe('General defaults save themselves', () => {
  it('has no Save button', async () => {
    await renderGeneral();
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  });

  it('saves the model as soon as it is picked', async () => {
    const { model } = await renderGeneral();
    expect(model.textContent).toContain('Claude Code default');
    fireEvent.click(model);
    fireEvent.click(screen.getByTestId('settings-default-option-claude-sonnet-5-5'));
    await waitFor(() => expect(api.updateConfig).toHaveBeenCalledWith({ server: { defaultProvider: 'claude', defaultModel: 'claude-sonnet-5-5' } }));
    await waitFor(() => expect(screen.getByTestId('settings-model-saved').textContent).toContain('Saved'));
    expect(screen.queryByTestId('settings-default-model-menu')).toBeNull();
  });

  it('can make another provider the default, keeping older models behind a toggle', async () => {
    const { model } = await renderGeneral();
    fireEvent.click(model);
    expect(screen.queryByTestId('settings-default-option-claude-opus-4-8')).toBeNull();
    fireEvent.click(screen.getByTestId('settings-default-older'));
    expect(screen.getByTestId('settings-default-option-claude-opus-4-8')).toBeTruthy();
    fireEvent.click(screen.getByTestId('settings-default-tab-antigravity'));
    fireEvent.click(screen.getByTestId('settings-default-option-agy:gemini-4-carbon'));
    await waitFor(() => expect(api.updateConfig).toHaveBeenCalledWith({ server: { defaultProvider: 'antigravity', defaultAntigravityModel: 'agy:gemini-4-carbon' } }));
    expect(screen.getByTestId('settings-default-model').textContent).toContain('Gemini 4 Carbon');
  });

  it('checks then saves the launch folder on blur', async () => {
    const { folder } = await renderGeneral();
    fireEvent.change(folder, { target: { value: '  ~/work ' } });
    fireEvent.blur(folder);
    await waitFor(() => expect(api.updateConfig).toHaveBeenCalledWith({ server: { defaultWorkingDirectory: '~/work' } }));
    expect(api.listDirectory).toHaveBeenCalledWith({ path: '~/work' });
    await waitFor(() => expect(screen.getByTestId('settings-launch-folder-saved').textContent).toContain('Saved'));
  });

  it('saves on Enter and not again on the blur that follows', async () => {
    const { folder } = await renderGeneral();
    fireEvent.change(folder, { target: { value: '~/work' } });
    fireEvent.keyDown(folder, { key: 'Enter' });
    await waitFor(() => expect(api.updateConfig).toHaveBeenCalledTimes(1));
    fireEvent.blur(folder);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.updateConfig).toHaveBeenCalledTimes(1);
  });

  it('shows an inline error and saves nothing when the folder is missing', async () => {
    api.listDirectory.mockRejectedValue(new Error('No such directory'));
    const { folder } = await renderGeneral();
    fireEvent.change(folder, { target: { value: '~/nope' } });
    fireEvent.blur(folder);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('No such directory'));
    expect(api.updateConfig).not.toHaveBeenCalled();
    expect(folder.getAttribute('aria-invalid')).toBe('true');
  });

  it('does not save a folder that did not change', async () => {
    const { folder } = await renderGeneral();
    fireEvent.blur(folder);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.listDirectory).not.toHaveBeenCalled();
    expect(api.updateConfig).not.toHaveBeenCalled();
  });
});

describe('settings routes', () => {
  it('knows its four sections and where the merged ones went', () => {
    expect(['general', 'models', 'background', 'system'].every(isSettingsSection)).toBe(true);
    expect(isSettingsSection('providers')).toBe(false);
    expect(MOVED_SECTIONS.providers).toBe('models');
    expect(MOVED_SECTIONS.endpoints).toBe('models');
    expect(isSettingsSection('auth')).toBe(false);
    expect(settingsPath('background')).toBe('/settings/background');
  });
});

describe('endpoint rows', () => {
  const endpoints = [
    { id: 'a', baseUrl: 'http://127.0.0.1:4141', model: 'google/gemini-4-neon', contextWindow: 200_000, apiKeyConfigured: false },
    { id: 'b', baseUrl: 'https://api.kimi.ai', model: 'k3.1-pro', contextWindow: 262_144, apiKeyConfigured: true },
  ];

  it('shows context compactly and keeps Edit and Remove in the row menu', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ClaudeEndpointsList endpoints={endpoints} onSave={onSave} />);
    expect(screen.getAllByText('200K context').length).toBeGreaterThan(0);
    expect(screen.getAllByText('262K context').length).toBeGreaterThan(0);
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: /^Actions for/ })[0]);
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith([
      { id: 'b', baseUrl: 'https://api.kimi.ai', model: 'k3.1-pro', contextWindow: 262_144 },
    ]));
  });
});

describe('saved key row', () => {
  it('keeps Change key and Remove key in its menu, and Add key on the row when none is saved', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<SecretKeyRow id="k" label="Anthropic" description="" placeholder="sk-ant-..." configured onSave={onSave} />);
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More Anthropic key actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change key' }));
    fireEvent.change(screen.getByLabelText('Anthropic key'), { target: { value: 'sk-ant-new' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('sk-ant-new'));

    fireEvent.click(screen.getByRole('button', { name: 'More Anthropic key actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove key' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));

    rerender(<SecretKeyRow id="k" label="Anthropic" description="" placeholder="sk-ant-..." configured={false} onSave={onSave} />);
    expect(screen.getByRole('button', { name: 'Add key' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'More Anthropic key actions' })).toBeNull();
  });
});

describe('a key file that is not there', () => {
  it('says the file is missing instead of Not set, and still offers a key', () => {
    render(<SecretKeyRow id="ts" label="TypeSafe" placeholder="key" configured={false} outside="missing-file" onSave={vi.fn()} />);
    expect(screen.getByTestId('ts-missing').textContent).toContain('Key file missing');
    expect(screen.getByRole('button', { name: 'Add key' })).toBeTruthy();
  });
});
