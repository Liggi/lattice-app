import { type JSX, useEffect, useState } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { usePlugins } from './PluginsContext';
import { ErrorText, SettingsGroup, SettingsRow } from '../components/Settings/settings-ui';
import { Switch } from '../components/Feedback/FeedbackSettingsSection';

/** One plugin as `GET /api/plugins` lists it under `catalog` (`services/plugins/plugin-registry.ts`). */
export interface PluginCatalogEntry {
  name: string;
  id: string | null;
  version: string | null;
  description: string | null;
  installed: boolean;
  enabled: boolean;
  loaded: boolean;
  error?: string;
}

/** The load error in plain words; a path stays in the tooltip rather than the line. */
function plainError(error: string): string {
  if (/^not installed/i.test(error)) return 'Package not installed';
  if (/does not exist\.?$/i.test(error)) return 'Not loaded: its file is missing';
  return `${/^not /i.test(error) ? '' : 'Not loaded: '}${error.replace(/\.$/, '')}`;
}

async function request<T>(method: 'GET' | 'PUT', body?: unknown): Promise<T> {
  const response = await fetch(method === 'GET' ? '/api/plugins' : '/api/plugins/enabled', {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(data?.error ?? `HTTP ${response.status}`);
  return data as T;
}

function PluginRow({ plugin, error, saving, onToggle }: {
  plugin: PluginCatalogEntry;
  error: string | undefined;
  saving: boolean;
  onToggle: (next: boolean) => void;
}): JSX.Element {
  const pending = plugin.installed && plugin.enabled !== plugin.loaded;
  let description: JSX.Element | string | undefined;
  if (error && plugin.enabled) {
    description = (
      <span className="flex items-start gap-1.5 text-rose-300">
        <AlertTriangle size={13} className="mt-px shrink-0" />
        <span className="break-words" title={error}>{plainError(error)}</span>
      </span>
    );
  } else if (pending) {
    description = (
      <span className="flex items-start gap-1.5 text-fg-2" data-testid="plugins-settings-restart">
        <RotateCw size={13} className="mt-[2px] shrink-0 text-amber-300" aria-hidden />
        <span>{plugin.enabled ? 'Restart Lattice to load' : 'Restart Lattice to unload'}</span>
      </span>
    );
  } else if (plugin.description) {
    description = plugin.description;
  }
  return (
    <SettingsRow
      testId="plugins-settings-row"
      label={<span className={`break-all ${error && plugin.enabled ? 'text-fg-2' : ''}`}>{plugin.name}</span>}
      description={description}
      muted={!plugin.enabled && !plugin.loaded}
      control={(
        <>
          {plugin.version && <span className="font-mono text-[12.5px] text-fg-2">{plugin.version}</span>}
          <Switch
            checked={plugin.enabled}
            onChange={onToggle}
            disabled={saving || (!plugin.installed && !plugin.enabled)}
            label={`${plugin.enabled ? 'Disable' : 'Enable'} ${plugin.name}`}
            testId="plugins-settings-switch"
          />
        </>
      )}
    />
  );
}

/**
 * Settings → System: every installed plugin and every one config.json names,
 * each with a switch that turns it on or off. A change is saved to config.json
 * at once and takes effect when Lattice restarts, which the row says until then.
 */
export function PluginsSettingsSection(): JSX.Element | null {
  const { webErrors } = usePlugins();
  const [catalog, setCatalog] = useState<PluginCatalogEntry[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    request<{ catalog?: PluginCatalogEntry[] }>('GET')
      .then((data) => { if (!cancelled) setCatalog(data.catalog ?? []); })
      .catch((err: unknown) => { if (!cancelled) setError(`Could not list plugins: ${err instanceof Error ? err.message : String(err)}`); });
    return () => { cancelled = true; };
  }, []);

  const toggle = async (name: string, enabled: boolean): Promise<void> => {
    const before = catalog;
    setSaving(name);
    setError(null);
    setCatalog((list) => list?.map((p) => (p.name === name ? { ...p, enabled } : p)) ?? list);
    try {
      const data = await request<{ catalog: PluginCatalogEntry[] }>('PUT', { name, enabled });
      setCatalog(data.catalog);
    } catch (err) {
      setCatalog(before);
      setError(`Could not ${enabled ? 'enable' : 'disable'} ${name}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(null);
    }
  };

  if (!catalog?.length && !error) return null;
  return (
    <SettingsGroup title="Plugins" testId="plugins-settings">
      {catalog?.map((plugin) => (
        <PluginRow
          key={plugin.name}
          plugin={plugin}
          error={plugin.error ?? (plugin.id && plugin.loaded ? webErrors.get(plugin.id) : undefined)}
          saving={saving !== null}
          onToggle={(next) => void toggle(plugin.name, next)}
        />
      ))}
      {error && <div className="py-3"><ErrorText>{error}</ErrorText></div>}
    </SettingsGroup>
  );
}
