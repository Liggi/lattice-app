// @vitest-environment happy-dom
/**
 * A fix session from Annotations starts on the model picked in the same menu
 * the New screen uses: Settings' default until something else is picked, and
 * the create call carries the same provider, model and effort fields the New
 * screen sends for that pick.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLaunchChoice,
  launchChoiceRequest,
  pickLaunchEffort,
  pickLaunchModel,
  pickLaunchModelAndEffort,
  type LaunchChoice,
} from '../../src/web/chat/components/Composer/launch-choice.js';
import {
  CLAUDE_CLI_DEFAULT_MODEL,
  ENDPOINT_GROUP,
  launchModelRequest,
  standaloneCodexEffortFrom,
  type LaunchDefaults,
  type LaunchModelOptions,
} from '../../src/web/chat/components/Composer/launch-models.js';
import { LaunchModelPicker } from '../../src/web/chat/components/Composer/LaunchModelPicker.js';
import { launchFix } from '../../src/web/chat/components/Annotations/annotations-client.js';
import { api } from '../../src/web/chat/services/api/index.js';

const defaults: LaunchDefaults = {
  claudeModel: CLAUDE_CLI_DEFAULT_MODEL,
  codexModel: 'gpt-6-astra',
  codexEffort: 'high',
  antigravityModel: 'agy:gemini-4-neon',
};

const CLAUDE_EFFORT_IDS = ['default', 'low', 'medium', 'high', 'xhigh', 'max'];
const CODEX_EFFORT_IDS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
// Any id naming a Haiku takes no effort but the default.
const HAIKU = 'haiku-fixture';

const models = [
  { id: CLAUDE_CLI_DEFAULT_MODEL, label: 'Claude Code default', isDefault: true, group: 'Claude', efforts: CLAUDE_EFFORT_IDS, defaultEffort: 'default' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5', group: 'Claude', efforts: CLAUDE_EFFORT_IDS, defaultEffort: 'default' },
  { id: HAIKU, label: 'Haiku', group: 'Claude', efforts: ['default'], defaultEffort: 'default' },
  { id: 'gpt-6-astra', label: 'Astra 6', isDefault: true, group: 'OpenAI', efforts: CODEX_EFFORT_IDS, defaultEffort: 'high' },
  { id: 'gpt-6.1-sol', label: 'Sol 6.1', group: 'OpenAI', efforts: CODEX_EFFORT_IDS, defaultEffort: 'high' },
  { id: 'agy:gemini-4-neon', label: 'Gemini 4 Neon', isDefault: true, group: 'Google', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'high' },
  { id: 'local-model', label: 'Local model', group: ENDPOINT_GROUP, detail: 'gpu.local' },
];

const claudeDefault: LaunchChoice = { provider: 'claude', model: null, effort: null, endpointModel: null };

afterEach(cleanup);

describe('defaultLaunchChoice', () => {
  it('starts on Settings\' provider, with no model named', () => {
    expect(defaultLaunchChoice({ defaultProvider: 'codex' }, false, [])).toEqual({ provider: 'codex', model: null, effort: null, endpointModel: null });
    expect(defaultLaunchChoice(undefined, false, [])).toEqual(claudeDefault);
  });

  it('starts on a saved endpoint when Settings names one that still exists', () => {
    expect(defaultLaunchChoice({ defaultProvider: 'endpoint', defaultEndpointModel: 'local-model' }, false, [{ model: 'local-model' }]))
      .toEqual({ provider: 'claude', model: null, effort: null, endpointModel: 'local-model' });
    expect(defaultLaunchChoice({ defaultProvider: 'endpoint', defaultEndpointModel: 'gone' }, false, [{ model: 'local-model' }]).endpointModel).toBeNull();
  });

  it('falls back to Claude when Settings names Inkling and it is not installed', () => {
    expect(defaultLaunchChoice({ defaultProvider: 'inkling' }, false, []).provider).toBe('claude');
    expect(defaultLaunchChoice({ defaultProvider: 'inkling' }, true, []).provider).toBe('inkling');
  });
});

describe('launchChoiceRequest', () => {
  it('sends no model for Claude Code\'s own default, and no effort at the default', () => {
    expect(launchChoiceRequest(claudeDefault, defaults)).toEqual({ provider: 'claude' });
  });

  it('sends an explicit Claude model and a non-default effort', () => {
    expect(launchChoiceRequest({ ...claudeDefault, model: 'claude-opus-5-5', effort: 'xhigh' }, defaults))
      .toEqual({ provider: 'claude', model: 'claude-opus-5-5', reasoningEffort: 'xhigh' });
  });

  it('sends Codex\'s default model, and its effort only when picked', () => {
    expect(launchChoiceRequest({ provider: 'codex', model: null, effort: null, endpointModel: null }, defaults)).toEqual({ provider: 'codex', model: 'gpt-6-astra' });
    expect(launchChoiceRequest({ provider: 'codex', model: 'gpt-6.1-sol', effort: 'max', endpointModel: null }, defaults))
      .toEqual({ provider: 'codex', model: 'gpt-6.1-sol', reasoningEffort: 'max' });
  });

  it('folds Antigravity\'s thinking level into its model id', () => {
    expect(launchChoiceRequest({ provider: 'antigravity', model: null, effort: null, endpointModel: null }, defaults))
      .toEqual({ provider: 'antigravity', model: 'agy:gemini-4-neon-high' });
    expect(launchChoiceRequest({ provider: 'antigravity', model: 'agy:gemini-4-neon', effort: 'low', endpointModel: null }, defaults))
      .toEqual({ provider: 'antigravity', model: 'agy:gemini-4-neon-low' });
  });

  it('starts a saved endpoint as a Claude session on its model, with no effort', () => {
    expect(launchChoiceRequest({ provider: 'claude', model: null, effort: 'high', endpointModel: 'local-model' }, defaults))
      .toEqual({ provider: 'claude', model: 'local-model' });
  });

  it('matches what the New screen sends for the same pick', () => {
    const choice: LaunchChoice = { provider: 'claude', model: 'claude-opus-5-5', effort: 'high', endpointModel: null };
    expect(launchChoiceRequest(choice, defaults)).toEqual(launchModelRequest({ provider: 'claude', model: 'claude-opus-5-5', effort: 'high', endpoint: null, defaults }));
  });
});

describe('server.defaultClaudeEffort', () => {
  const configured: LaunchDefaults = { ...defaults, claudeModel: 'claude-opus-5-6', claudeEffort: 'medium' };
  const request = (model: string | null, effort: string | null, endpoint: string | null = null) =>
    launchModelRequest({ provider: 'claude', model, effort, endpoint, defaults: configured });

  it('starts Claude sessions on the configured effort unless another is picked', () => {
    expect(request(null, null)).toEqual({ provider: 'claude', model: 'claude-opus-5-6', reasoningEffort: 'medium' });
    expect(request(null, 'high')).toEqual({ provider: 'claude', model: 'claude-opus-5-6', reasoningEffort: 'high' });
    expect(request(null, 'default')).toEqual({ provider: 'claude', model: 'claude-opus-5-6' });
  });

  it('sends no effort for a model without that level or a saved endpoint', () => {
    expect(request('claude-haiku-5-5', null)).toEqual({ provider: 'claude', model: 'claude-haiku-5-5' });
    expect(request(null, null, 'local-model')).toEqual({ provider: 'claude', model: 'local-model' });
  });
});

describe('standaloneCodexEffortFrom and launchModelRequest', () => {
  it('reads only known Codex efforts from server.defaultCodexEffort', () => {
    expect(standaloneCodexEffortFrom({ defaultCodexEffort: 'medium' })).toBe('medium');
    expect(standaloneCodexEffortFrom({ defaultCodexEffort: '  high  ' })).toBe('high');
    expect(standaloneCodexEffortFrom({ defaultCodexEffort: '' })).toBeUndefined();
    expect(standaloneCodexEffortFrom({ defaultCodexEffort: '   ' })).toBeUndefined();
    expect(standaloneCodexEffortFrom({ defaultCodexEffort: 'bogus' })).toBeUndefined();
    expect(standaloneCodexEffortFrom(undefined)).toBeUndefined();
  });

  it('sends the configured effort on standalone Codex sessions and respects explicit overrides', () => {
    const configured: LaunchDefaults = {
      claudeModel: CLAUDE_CLI_DEFAULT_MODEL,
      codexModel: 'gpt-6.3-astra',
      codexEffort: 'medium',
      codexEffortConfigured: true,
      antigravityModel: 'agy:gemini-4-neon',
    };
    expect(launchModelRequest({ provider: 'codex', model: null, effort: null, endpoint: null, defaults: configured }))
      .toEqual({ provider: 'codex', model: 'gpt-6.3-astra', reasoningEffort: 'medium' });
    expect(launchModelRequest({ provider: 'codex', model: 'gpt-6.1-sol', effort: null, endpoint: null, defaults: configured }))
      .toEqual({ provider: 'codex', model: 'gpt-6.1-sol', reasoningEffort: 'medium' });
    expect(launchModelRequest({ provider: 'codex', model: null, effort: 'high', endpoint: null, defaults: configured }))
      .toEqual({ provider: 'codex', model: 'gpt-6.3-astra', reasoningEffort: 'high' });
    expect(launchChoiceRequest({ provider: 'codex', model: null, effort: null, endpointModel: null }, configured))
      .toEqual({ provider: 'codex', model: 'gpt-6.3-astra', reasoningEffort: 'medium' });
    // Non-Codex providers stay unaffected by server.defaultCodexEffort.
    expect(launchModelRequest({ provider: 'claude', model: null, effort: null, endpoint: null, defaults: configured }))
      .toEqual({ provider: 'claude' });
  });

  it('clamps a configured Codex default effort to the chosen model\'s top supported effort', () => {
    const ultraDefault: LaunchDefaults = {
      claudeModel: CLAUDE_CLI_DEFAULT_MODEL,
      codexModel: 'gpt-6.3-astra',
      codexEffort: 'ultra',
      codexEffortConfigured: true,
      antigravityModel: 'agy:gemini-4-neon',
    };
    // Luna caps at max.
    expect(launchModelRequest({ provider: 'codex', model: 'gpt-5.6-luna', effort: null, endpoint: null, defaults: ultraDefault }))
      .toEqual({ provider: 'codex', model: 'gpt-5.6-luna', reasoningEffort: 'max' });
    expect(launchModelRequest({ provider: 'codex', model: 'gpt-6-astra', effort: null, endpoint: null, defaults: ultraDefault }))
      .toEqual({ provider: 'codex', model: 'gpt-6-astra', reasoningEffort: 'ultra' });
  });

  it('sends coordinator Codex effort for projects and keeps unconfigured standalone fallback intact', () => {
    const projectDefaults: LaunchDefaults = {
      claudeModel: CLAUDE_CLI_DEFAULT_MODEL,
      codexModel: 'gpt-6.3-astra',
      codexEffort: 'high',
      codexEffortConfigured: false,
      antigravityModel: 'agy:gemini-4-neon',
    };
    expect(launchModelRequest({ provider: 'codex', model: null, effort: null, endpoint: null, defaults: projectDefaults, coordinator: true }))
      .toEqual({ provider: 'codex', model: 'gpt-6.3-astra', reasoningEffort: 'high' });
    expect(launchModelRequest({ provider: 'codex', model: null, effort: 'low', endpoint: null, defaults: projectDefaults, coordinator: true }))
      .toEqual({ provider: 'codex', model: 'gpt-6.3-astra', reasoningEffort: 'low' });
    // Unconfigured standalone session omits reasoningEffort so the server's own fallback applies.
    expect(launchModelRequest({ provider: 'codex', model: null, effort: null, endpoint: null, defaults: projectDefaults, coordinator: false }))
      .toEqual({ provider: 'codex', model: 'gpt-6.3-astra' });
  });
});

describe('picking in the menu', () => {
  it('moves to another provider at its default effort', () => {
    const picked = pickLaunchModel({ ...claudeDefault, effort: 'max' }, models, 'gpt-6.1-sol', 'gpt-6.1-sol', defaults);
    expect(picked).toEqual({ provider: 'codex', model: 'gpt-6.1-sol', effort: null, endpointModel: null });
  });

  it('drops an effort the newly picked model does not take', () => {
    expect(pickLaunchModel({ ...claudeDefault, effort: 'max' }, models, HAIKU, HAIKU, defaults).effort).toBeNull();
    expect(pickLaunchModel({ ...claudeDefault, effort: 'max' }, models, 'claude-opus-5-5', 'claude-opus-5-5', defaults).effort).toBe('max');
  });

  it('picks a saved endpoint', () => {
    expect(pickLaunchModel(claudeDefault, models, 'local-model', 'local-model', defaults)).toEqual({ provider: 'claude', model: null, effort: null, endpointModel: 'local-model' });
  });

  it('takes an effort on another provider\'s tab as that provider\'s default model', () => {
    expect(pickLaunchEffort(claudeDefault, 'low', 'OpenAI', defaults)).toEqual({ provider: 'codex', model: null, effort: 'low', endpointModel: null });
  });

  it('takes a cell of the pad as both model and effort', () => {
    expect(pickLaunchModelAndEffort({ ...claudeDefault, endpointModel: 'local-model' }, models, 'claude-opus-5-5', 'xhigh', 'claude-opus-5-5', defaults))
      .toEqual({ provider: 'claude', model: 'claude-opus-5-5', effort: 'xhigh', endpointModel: null });
  });
});

describe('LaunchModelPicker', () => {
  const options: LaunchModelOptions = {
    models,
    effortsByGroup: {
      Claude: CLAUDE_EFFORT_IDS.map((id) => ({ id, label: id, isDefault: id === 'default' })),
      OpenAI: CODEX_EFFORT_IDS.map((id) => ({ id, label: id, isDefault: id === 'high' })),
    },
    note: undefined,
    defaults,
    endpoints: [],
  };

  it('shows the chosen model and effort on its button', () => {
    render(<LaunchModelPicker value={{ ...claudeDefault, model: 'claude-opus-5-5', effort: 'xhigh' }} options={options} onChange={vi.fn()} />);
    expect(screen.getByTestId('launch-model-trigger').textContent).toBe('Opus 5.5xhigh');
  });

  it('opens the Composer\'s menu, and a pick on another provider\'s tab reports that provider', () => {
    const onChange = vi.fn();
    const onOpenChange = vi.fn();
    render(<LaunchModelPicker value={claudeDefault} options={options} onChange={onChange} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByTestId('launch-model-trigger'));
    expect(screen.getByTestId('model-menu')).toBeTruthy();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByTestId('model-group-OpenAI'));
    fireEvent.click(screen.getByTestId('model-option-gpt-6.1-sol'));
    expect(onChange).toHaveBeenLastCalledWith({ provider: 'codex', model: 'gpt-6.1-sol', effort: null, endpointModel: null });
  });

  it('picks a saved endpoint from its tab', () => {
    const onChange = vi.fn();
    render(<LaunchModelPicker value={claudeDefault} options={options} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('launch-model-trigger'));
    fireEvent.click(screen.getByTestId(`model-group-${ENDPOINT_GROUP}`));
    fireEvent.click(screen.getByTestId('model-option-local-model'));
    expect(onChange).toHaveBeenLastCalledWith({ provider: 'claude', model: null, effort: null, endpointModel: 'local-model' });
  });

  it('closes on Escape before anything around it hears the key', () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    render(<LaunchModelPicker value={claudeDefault} options={options} onChange={vi.fn()} />);
    fireEvent.click(screen.getByTestId('launch-model-trigger'));
    fireEvent.keyDown(screen.getByTestId('model-menu'), { key: 'Escape' });
    expect(screen.queryByTestId('model-menu')).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    window.removeEventListener('keydown', outer);
  });
});

describe('launchFix', () => {
  it('starts the fix on the picked model, then records the session', async () => {
    const createConversation = vi.spyOn(api, 'createConversation').mockResolvedValue({ conversationId: 'conv-new' } as Awaited<ReturnType<typeof api.createConversation>>);
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith('fix-brief') ? { ids: ['a1'], prompt: 'Fix it', workingDirectory: '/repo' } : { url: '/c/conv-new' },
    )));
    vi.stubGlobal('fetch', fetchMock);
    await launchFix(['a1'], { provider: 'codex', model: 'gpt-6.1-sol', reasoningEffort: 'max' }, 'bypassPermissions');
    expect(createConversation).toHaveBeenCalledWith({
      provider: 'codex',
      model: 'gpt-6.1-sol',
      reasoningEffort: 'max',
      message: 'Fix it',
      workingDirectory: '/repo',
      permissionMode: 'bypassPermissions',
    });
    await launchFix(['a1'], { provider: 'claude' });
    expect(createConversation).toHaveBeenLastCalledWith({ provider: 'claude', message: 'Fix it', workingDirectory: '/repo' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toEqual({ ids: ['a1'], conversationId: 'conv-new' });
    vi.unstubAllGlobals();
    createConversation.mockRestore();
  });
});
