import React, { type JSX, useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Loader2, Plus } from 'lucide-react';
import { contextWindowProblem, endpointHost, endpointModelOption, endpointModelProblem } from '@/constants/claude-endpoint';
import { endpointModelName } from '@/constants/model-display';
import { api } from '../../services/api';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import type { ClaudeEndpointSetting } from '../../services/api/types';
import { BTN, BTN_PRIMARY, ErrorText, FormCard, INPUT as SETTINGS_INPUT, MoreMenu, Segmented, SettingsCard } from './settings-ui';

/** One endpoint as sent to the server: `apiKey` a string replaces, null removes, absent keeps. */
export type ClaudeEndpointUpdate = Omit<ClaudeEndpointSetting, 'apiKeyConfigured'>;

const INPUT = SETTINGS_INPUT;

/** Models the session picker lists, which must not repeat; OpenAI-compatible endpoints are not in it. */
function sessionModels(endpoints: ClaudeEndpointSetting[]): string[] {
  return endpoints.filter((endpoint) => endpoint.protocol !== 'openai').map((endpoint) => endpoint.model);
}

function newId(): string {
  return `ep-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Settings → Models, custom endpoints: loads and saves the endpoint list. */
export function EndpointsSection(): JSX.Element {
  const [endpoints, setEndpoints] = useState<ClaudeEndpointSetting[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { setClaudeEndpointsFrom } = usePreferencesContext();

  useEffect(() => {
    api.getConfig()
      .then((config) => setEndpoints(config.claudeEndpoints ?? []))
      .catch((err: unknown) => setLoadError(err instanceof Error ? err.message : String(err)));
  }, []);

  const save = useCallback(async (list: ClaudeEndpointUpdate[]) => {
    const config = await api.updateConfig({ claudeEndpoints: list });
    setEndpoints(config.claudeEndpoints ?? []);
    setClaudeEndpointsFrom(config);
  }, [setClaudeEndpointsFrom]);

  if (loadError) return <ErrorText>Could not load endpoints: {loadError}</ErrorText>;
  if (!endpoints) return <p className="flex items-center gap-2 text-[13px] text-fg-3"><Loader2 size={14} className="animate-spin" />Loading</p>;
  return <ClaudeEndpointsList endpoints={endpoints} onSave={save} />;
}

/**
 * Servers a Claude session can run on instead of Anthropic, and
 * OpenAI-compatible servers for background calls. Each row says which.
 */
export function ClaudeEndpointsList({ endpoints, onSave }: {
  endpoints: ClaudeEndpointSetting[];
  /** Saves the whole list; rejects with the server's reason. */
  onSave: (endpoints: ClaudeEndpointUpdate[]) => Promise<void>;
}): JSX.Element {
  // The endpoint being edited, 'new' while adding one, or null.
  const [editing, setEditing] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unchanged = (): ClaudeEndpointUpdate[] => endpoints.map(({ apiKeyConfigured: _shown, ...rest }) => rest);

  const save = async (list: ClaudeEndpointUpdate[], id: string): Promise<boolean> => {
    setBusyId(id);
    setError(null);
    try {
      await onSave(list);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the endpoint');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const remove = (id: string): void => {
    void save(unchanged().filter((endpoint) => endpoint.id !== id), id).then((ok) => { if (ok && editing === id) setEditing(null); });
  };

  const submit = async (next: ClaudeEndpointUpdate): Promise<void> => {
    const list = editing === 'new'
      ? [...unchanged(), next]
      : unchanged().map((endpoint) => (endpoint.id === next.id ? next : endpoint));
    if (await save(list, next.id)) setEditing(null);
  };

  const form = (initial: ClaudeEndpointSetting | null, id: string | null): JSX.Element => (
    <div className="py-3">
      <EndpointForm
        initial={initial}
        others={sessionModels(id ? endpoints.filter((other) => other.id !== id) : endpoints)}
        busy={id ? busyId === id : busyId !== null}
        error={error}
        onCancel={() => { setEditing(null); setError(null); }}
        onSubmit={submit}
      />
    </div>
  );

  return (
    <section aria-label="Custom endpoints" data-testid="claude-endpoints" className="pt-7">
      <div className="flex items-end justify-between gap-4 pb-2.5">
        <h2 className="text-[15px] font-medium text-fg">Custom endpoints</h2>
        <button type="button" onClick={() => { setEditing('new'); setError(null); }} disabled={editing === 'new'} className={BTN} data-testid="claude-endpoint-add">
          <Plus size={14} />
          <span>Add endpoint</span>
        </button>
      </div>
      <SettingsCard>
        {endpoints.length === 0 && editing !== 'new' && (
          <p className="py-3.5 text-[13px] text-fg-3">None yet. Add llama.cpp, Ollama, LM Studio, OpenRouter or any server that speaks one of those APIs</p>
        )}
        {endpoints.map((endpoint) => editing === endpoint.id ? <div key={endpoint.id}>{form(endpoint, endpoint.id)}</div> : (
          <EndpointRow
            key={endpoint.id}
            endpoint={endpoint}
            busy={busyId === endpoint.id}
            disabled={busyId !== null}
            onEdit={() => { setEditing(endpoint.id); setError(null); }}
            onRemove={() => remove(endpoint.id)}
          />
        ))}
        {editing === 'new' && form(null, null)}
        {error && editing === null && <div className="py-3"><ErrorText>{error}</ErrorText></div>}
      </SettingsCard>
    </section>
  );
}

/** 1000000 → "1M", 262144 → "262K". */
function compactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

/** One endpoint in two lines: its name and model id, then where it is, how much it holds and what it runs. */
function EndpointRow({ endpoint, busy, disabled, onEdit, onRemove }: {
  endpoint: ClaudeEndpointSetting;
  busy: boolean;
  disabled: boolean;
  onEdit: () => void;
  onRemove: () => void;
}): JSX.Element {
  const openai = endpoint.protocol === 'openai';
  const host = endpointHost(endpoint.baseUrl);
  const name = openai ? host : endpointModelOption(endpoint).label;
  const context = !openai && endpoint.contextWindow ? `${compactTokens(endpoint.contextWindow)} context` : null;
  const menu = busy
    ? <span className="flex h-7 w-7 items-center justify-center"><Loader2 size={14} className="animate-spin text-fg-3" aria-label="Saving" /></span>
    : <MoreMenu label={`Actions for ${name}`} items={[{ label: 'Edit', onSelect: onEdit, disabled }, { label: 'Remove', destructive: true, onSelect: onRemove, disabled }]} />;
  return (
    <div className="flex items-start gap-3 py-3" data-testid="claude-endpoint-row">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span className="text-[14px] font-medium text-fg break-words">{name}</span>
          {name !== endpoint.model && <span className="min-w-0 font-mono text-[12.5px] text-fg-2 break-words">{endpoint.model}</span>}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[12.5px] text-fg-3">
          <span className="min-w-0 font-mono text-[12px] break-words">{host}</span>
          {context && <span className="whitespace-nowrap">{context}</span>}
          {openai && <span>Background</span>}
        </p>
      </div>
      <div className="shrink-0">{menu}</div>
    </div>
  );
}

/** Adds or edits one endpoint, in a card with Cancel and Save in its footer. */
function EndpointForm({ initial, others, busy, error, onCancel, onSubmit }: {
  initial: ClaudeEndpointSetting | null;
  others: string[];
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (endpoint: ClaudeEndpointUpdate) => Promise<void>;
}): JSX.Element {
  const [protocol, setProtocol] = useState<'anthropic' | 'openai'>(initial?.protocol ?? 'anthropic');
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? '');
  const [model, setModel] = useState(initial?.model ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [contextWindow, setContextWindow] = useState(initial?.contextWindow ? String(initial.contextWindow) : '');
  const [apiKey, setApiKey] = useState('');
  const [authScheme, setAuthScheme] = useState<'bearer' | 'x-api-key'>(initial?.authScheme ?? 'bearer');
  const [readsImages, setReadsImages] = useState(initial?.readsImages === true);
  const [removeKey, setRemoveKey] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const keySaved = initial?.apiKeyConfigured === true;
  const openai = protocol === 'openai';
  const modelProblem = model.trim() && !openai ? endpointModelProblem(model, others) : null;
  // "32,768" and "32 768" read as 32768; anything else is shown as a problem.
  const windowText = contextWindow.replace(/[\s,_]/g, '');
  const windowValue = windowText === '' ? undefined : /^\d+$/.test(windowText) ? Number(windowText) : NaN;
  const windowProblem = windowText === '' || openai ? null : contextWindowProblem(windowValue);
  const ready = baseUrl.trim() !== '' && model.trim() !== '' && !modelProblem && !windowProblem;

  const submit = (): void => {
    if (!ready || busy) return;
    void onSubmit({
      id: initial?.id ?? newId(),
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      ...(!openai && name.trim() ? { name: name.trim() } : {}),
      ...(openai ? { protocol } : windowValue !== undefined ? { contextWindow: windowValue } : {}),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : removeKey ? { apiKey: null } : {}),
      ...(!openai && authScheme === 'x-api-key' ? { authScheme } : {}),
      ...(!openai && readsImages ? { readsImages } : {}),
    });
  };

  return (
    <div onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onCancel(); }}>
    <FormCard
      testId="claude-endpoint-form"
      footer={(
        <>
          <button type="button" onClick={onCancel} disabled={busy} className={BTN}>Cancel</button>
          <button type="button" onClick={submit} disabled={!ready || busy} className={BTN_PRIMARY}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : initial ? 'Save endpoint' : 'Add endpoint'}
          </button>
        </>
      )}
    >
      <p className="text-[14px] font-medium text-fg">{initial ? 'Edit endpoint' : 'New endpoint'}</p>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-[12.5px] font-medium text-fg-2">Speaks</span>
          <Segmented label="The API the server speaks" value={protocol} options={[['anthropic', 'Anthropic API'], ['openai', 'OpenAI API']] as const} onChange={setProtocol} disabled={busy} />
        </div>
        <p className="text-[12.5px] text-fg-3">
          {openai ? 'OpenAI-compatible servers run background calls, chosen under Background' : 'Anthropic API servers can run Claude sessions, picked from the model menu'}
        </p>
      </div>
      <div className="space-y-2">
        <label htmlFor="claude-endpoint-url" className="text-[12.5px] font-medium text-fg-2">Server URL</label>
        <input
          id="claude-endpoint-url"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder={openai ? 'http://127.0.0.1:11434/v1' : 'http://127.0.0.1:8080'}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          disabled={busy}
          className={INPUT}
        />
      </div>
      <div className="space-y-2">
        <label htmlFor="claude-endpoint-model" className="text-[12.5px] font-medium text-fg-2">{openai ? 'Default model' : 'Model'}</label>
        <input
          id="claude-endpoint-model"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder={openai ? 'e.g. qwen3:4b. Each background job can name another' : 'The name the server serves, e.g. qwen3-coder'}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          className={INPUT}
        />
        {modelProblem && <p className="text-[12.5px] text-amber-300">{modelProblem}</p>}
      </div>
      {!openai && <div className="space-y-2">
        <label htmlFor="claude-endpoint-name" className="text-[12.5px] font-medium text-fg-2 flex items-center gap-2">
          Name
          <span className="font-normal text-fg-3">Optional</span>
        </label>
        <input
          id="claude-endpoint-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="What the model picker calls it"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          className={INPUT.replace('font-mono', 'font-sans')}
        />
        {model.trim() && (
          <p className="text-[12.5px] text-fg-3">
            {name.trim() ? `The picker shows ${name.trim()}` : `Leave empty to show ${endpointModelName(model.trim())}`}
          </p>
        )}
      </div>}
      {!openai && <div className="space-y-2">
        <label htmlFor="claude-endpoint-context" className="text-[12.5px] font-medium text-fg-2 flex items-center gap-2">
          Context window
          <span className="font-normal text-fg-3">Optional</span>
        </label>
        <input
          id="claude-endpoint-context"
          value={contextWindow}
          onChange={(e) => setContextWindow(e.target.value)}
          placeholder="e.g. 32768. Default 200,000"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          className={INPUT}
        />
        {windowProblem && <p className="text-[12.5px] text-amber-300">{windowProblem}</p>}
      </div>}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="claude-endpoint-key" className="text-[12.5px] font-medium text-fg-2 flex items-center gap-2">
            API key
            <span className="font-normal text-fg-3">Optional</span>
          </label>
          {keySaved && !removeKey && (
            <button
              type="button"
              onClick={() => { setRemoveKey(true); setApiKey(''); }}
              disabled={busy}
              className="text-[12.5px] text-fg-3 hover:text-rose-300 transition-colors cursor-pointer disabled:opacity-50"
            >
              Remove key
            </button>
          )}
        </div>
        <div className="relative">
          <input
            id="claude-endpoint-key"
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => { setApiKey(e.target.value); setRemoveKey(false); }}
            placeholder={removeKey ? 'Removed when you save' : keySaved ? 'Saved' : 'Only if the server asks for one'}
            autoComplete="off"
            disabled={busy}
            className={`${INPUT} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            aria-label={showKey ? 'Hide key' : 'Show key'}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-fg-3 hover:text-fg transition-colors cursor-pointer"
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </div>
      {!openai && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="text-[12.5px] font-medium text-fg-2">Send key as</span>
        <Segmented label="The header the key is sent in" value={authScheme} options={[['bearer', 'Bearer token'], ['x-api-key', 'x-api-key']] as const} onChange={setAuthScheme} disabled={busy} />
      </div>}
      {!openai && <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-[12.5px] font-medium text-fg-2">Reads images</span>
          <Segmented label="Whether the model reads images" value={readsImages} options={[[false, 'No'], [true, 'Yes']] as const} onChange={setReadsImages} disabled={busy} />
        </div>
        <p className="text-[12.5px] text-fg-3">Sessions on a model that can't read images won't be asked to open any</p>
      </div>}
      {error && <ErrorText>{error}</ErrorText>}
    </FormCard>
    </div>
  );
}
