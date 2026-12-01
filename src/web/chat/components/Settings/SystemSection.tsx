import { type JSX, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download } from 'lucide-react';
import { api } from '../../services/api';
import type { AppConfig } from '../../services/api/types';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { UpdateSettingsSection } from '../Update/UpdateNotice';
import { PluginsSettingsSection } from '../../plugins/PluginsSettingsSection';
import { FeedbackSettingsSection } from '../Feedback/FeedbackSettingsSection';
import { RestartSessionsRow } from './RestartSessionsRow';
import { SecretKeyRow } from './SecretKeyRow';
import { BTN, ErrorText, ICON_BTN, SettingsGroup, SettingsRow } from './settings-ui';

/** This machine: where to open Lattice, its version and plugins, the keys other services use, feedback and upkeep. */
export function SystemSection(): JSX.Element {
  return (
    <>
      <AccessGroup />
      <div className="pt-7 empty:hidden"><UpdateSettingsSection /></div>
      <div className="pt-7 empty:hidden"><PluginsSettingsSection /></div>
      <div className="pt-7"><IntegrationsGroup /></div>
      <div className="pt-7"><FeedbackSettingsSection /></div>
      <div className="pt-7">
        <SettingsGroup title="Maintenance" testId="settings-maintenance">
          <RestartSessionsRow />
          <SettingsRow
            label="Export diagnostics"
            description="Server, daemon, event, permission and browser logs from the last 10 minutes"
            control={(
              <button onClick={() => api.exportLogs(10)} className={BTN} data-testid="settings-export-diagnostics">
                <Download size={14} />
                Export
              </button>
            )}
          />
        </SettingsGroup>
      </div>
    </>
  );
}

/** Keys for outside services Lattice calls on its own, such as TypeSafe's Jev. */
function IntegrationsGroup(): JSX.Element {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getConfig().then(setConfig).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);
  const saveTypeSafe = useCallback(async (apiKey: string | null) => setConfig(await api.updateConfig({ typesafe: { apiKey } })), []);
  const source = config?.typesafe?.keySource;
  return (
    <SettingsGroup title="Integrations" testId="settings-integrations">
      <SecretKeyRow
        id="typesafe-key"
        label="TypeSafe"
        icon={null}
        placeholder="TypeSafe key"
        configured={config?.typesafe?.apiKeyConfigured === true}
        outside={source === 'env' || source === 'file' || source === 'missing-file' ? source : null}
        description={source === 'missing-file' && config?.typesafe?.apiKeyFile ? <span className="block overflow-x-auto whitespace-nowrap font-mono text-[12px]">{config.typesafe.apiKeyFile}</span> : undefined}
        onSave={saveTypeSafe}
      />
      {error && <div className="py-3"><ErrorText>{error}</ErrorText></div>}
    </SettingsGroup>
  );
}

function CopyButton({ text, label }: { text: string; label: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() => { void navigator.clipboard.writeText(text); setCopied(true); }}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      className={ICON_BTN}
    >
      {copied ? <CheckCircle2 size={15} className="text-emerald-400" /> : <Copy size={15} />}
    </button>
  );
}

function Mono({ children }: { children: string }): JSX.Element {
  return <span className="font-mono text-[12.5px] text-fg-2 break-words">{children}</span>;
}

function Current(): JSX.Element {
  return <span className="ml-2 text-[13px] font-normal text-fg-2">This device</span>;
}

function AccessGroup(): JSX.Element {
  const { serverConfig } = usePreferencesContext();
  const currentUrl = window.location.origin;
  const isLocal = currentUrl.includes('localhost') || currentUrl.includes('127.0.0.1');
  const port = serverConfig?.port || 3001;
  const localUrl = `http://localhost:${port}`;
  const [tailscale, setTailscale] = useState({
    tailscaleIp: serverConfig?.tailscaleIp ?? null,
    tailscaleCli: serverConfig?.tailscaleCli ?? null,
    tailscaleServe: serverConfig?.tailscaleServe ?? null,
  });

  useEffect(() => {
    let cancelled = false;
    api.detectTailscale().then((detected) => {
      if (!cancelled) setTailscale(detected);
    }).catch((err: unknown) => {
      console.error('Failed to check for Tailscale:', err);
    });
    return () => { cancelled = true; };
  }, []);

  const { tailscaleIp } = tailscale;
  const tailscaleUrl = tailscaleIp ? `http://${tailscaleIp}:${port}` : null;
  // A loopback bind cannot be reached at the tailnet IP; `tailscale serve` proxies to it.
  const host = serverConfig?.host;
  const listensLocallyOnly = !host || host === 'localhost' || host === '::1' || host.startsWith('127.');
  // The server picks a port that leaves anything already served (say, another Lattice) alone.
  const serveCommand = tailscale.tailscaleServe?.command ?? null;
  const serveUrl = tailscale.tailscaleServe?.url ?? null;
  const tailnetWarning = 'Anyone on your tailnet who can open it can run agents as you';

  let tailscaleRow: JSX.Element;
  if (tailscaleIp && listensLocallyOnly && !serveCommand && serveUrl) {
    tailscaleRow = (
      <SettingsRow
        label={<>Tailscale{!isLocal && <Current />}</>}
        description={<><Mono>{serveUrl}</Mono><span className="mt-0.5 block">{tailnetWarning}</span></>}
        control={<CopyButton text={serveUrl} label="Copy Tailscale address" />}
      />
    );
  } else if (tailscaleIp && listensLocallyOnly && serveCommand) {
    tailscaleRow = (
      <SettingsRow
        label={<>Tailscale{!isLocal && <Current />}</>}
        description="Listens on this machine only. Run this here to reach it from your tailnet"
      >
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-line bg-bg/50 px-2.5 py-1.5 font-mono text-[12.5px] text-fg-2" data-testid="tailscale-serve-command">{serveCommand}</code>
          <CopyButton text={serveCommand} label="Copy command" />
        </div>
        <p className="text-[12.5px] text-fg-3">Then open {serveUrl ? <Mono>{serveUrl}</Mono> : 'the https://….ts.net address it prints'}. {tailnetWarning}</p>
      </SettingsRow>
    );
  } else if (tailscaleUrl) {
    tailscaleRow = (
      <SettingsRow
        label={<>Tailscale{!isLocal && <Current />}</>}
        description={<Mono>{tailscaleUrl}</Mono>}
        control={<CopyButton text={tailscaleUrl} label="Copy Tailscale address" />}
      />
    );
  } else {
    tailscaleRow = (
      <SettingsRow
        label={<>Tailscale{!isLocal && <Current />}</>}
        description="Not found on this machine. Install it, sign in, then reopen this page"
      />
    );
  }

  return (
    <SettingsGroup title="Access" testId="settings-access">
      <SettingsRow
        label={<>Local{isLocal && <Current />}</>}
        description={<Mono>{localUrl}</Mono>}
        control={<CopyButton text={localUrl} label="Copy local address" />}
      />
      {tailscaleRow}
    </SettingsGroup>
  );
}
