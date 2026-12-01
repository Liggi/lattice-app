import { type JSX, useState } from 'react';
import { Check, Loader2, RotateCw } from 'lucide-react';
import { BTN, SettingsRow } from './settings-ui';

/** "3 restarted", "Nothing to restart", with sessions left running after it. */
function resultText(restarted: number, kept: number): string {
  const done = restarted ? `${restarted} restarted` : 'Nothing to restart';
  return kept ? `${done}, ${kept} busy left running` : done;
}

/** Ends idle sessions' Claude Code and Codex processes so each starts fresh on its next message. */
export function RestartSessionsRow(): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);

  const restart = async () => {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch('/api/sessions/restart-idle', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      const data = (await response.json().catch(() => ({}))) as { restarted?: number; kept?: number; error?: string };
      if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
      setResult({ text: resultText(data.restarted ?? 0, data.kept ?? 0), failed: false });
    } catch (error) {
      setResult({ text: `Could not restart: ${error instanceof Error ? error.message : String(error)}`, failed: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsRow
      testId="restart-sessions"
      label="Restart idle sessions"
      description="Picks up external MCP sign-ins and config changes without stopping busy sessions"
      control={(
        <>
          {result && (
            <span className={`flex items-center gap-1 text-[12.5px] ${result.failed ? 'text-rose-300' : 'text-fg-2'}`} data-testid="restart-sessions-result">
              {!result.failed && <Check size={13} className="text-emerald-400" aria-hidden />}
              {result.text}
            </span>
          )}
          <button onClick={() => void restart()} disabled={busy} className={BTN} data-testid="restart-sessions-button">
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RotateCw size={14} aria-hidden />}
            Restart
          </button>
        </>
      )}
    />
  );
}
