import type { JSX } from 'react';
import { AlertTriangle } from 'lucide-react';
import { usePlugins } from './PluginsContext';
import { SettingsGroup, SettingsRow } from '../components/Settings/settings-ui';

/** The load error in plain words; a path stays in the tooltip rather than the line. */
function plainError(error: string): string {
  if (/^not installed/i.test(error)) return 'Package not installed';
  if (/does not exist\.?$/i.test(error)) return 'Not loaded: its file is missing';
  return `${/^not /i.test(error) ? '' : 'Not loaded: '}${error.replace(/\.$/, '')}`;
}

/** Settings → System: the plugins config.json names, so none runs unseen. Absent when there are none. */
export function PluginsSettingsSection(): JSX.Element | null {
  const { plugins, webErrors } = usePlugins();
  if (plugins.length === 0) return null;
  return (
    <SettingsGroup title="Plugins" testId="plugins-settings">
      {plugins.map((plugin) => {
        const error = plugin.error ?? (plugin.id ? webErrors.get(plugin.id) : undefined);
        return (
          <SettingsRow
            key={plugin.name}
            testId="plugins-settings-row"
            label={<span className={`break-all ${error ? 'text-fg-2' : ''}`}>{plugin.name}</span>}
            description={error ? (
              <span className="flex items-start gap-1.5 text-rose-300">
                <AlertTriangle size={13} className="mt-px shrink-0" />
                <span className="break-words" title={error}>{plainError(error)}</span>
              </span>
            ) : undefined}
            control={plugin.version ? <span className="font-mono text-[12.5px] text-fg-2">{plugin.version}</span> : undefined}
          />
        );
      })}
    </SettingsGroup>
  );
}
