import { type JSX, type ReactNode, useCallback, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { CODEX_MODELS, DEFAULT_CODEX_MODEL_ID, formatCodexModelLabel } from '@/constants/codex-models';
import { ANTIGRAVITY_MODELS, DEFAULT_ANTIGRAVITY_PICKER_ID, antigravityModelEntry } from '@/constants/antigravity-models.js';
import { INKLING_MODELS } from '@/constants/inkling-models.js';
import { endpointModelOption } from '@/constants/claude-endpoint';
import { formatClaudeModelLabel } from '@/constants/claude-models';
import { useClaudeModels } from '../../hooks/useClaudeModels';
import { useInklingStatus } from '../../hooks/useInklingStatus';
import { ModelMark, type ModelMarkKind } from '../Composer/ModelMark';
import type { ClaudeEndpointSetting } from '../../services/api/types';
import { useDismiss } from '../../hooks/useDismiss';
import { PickerTrigger } from './settings-ui';

export type DefaultProvider = 'claude' | 'codex' | 'antigravity' | 'inkling' | 'endpoint';

/** What new sessions start on: a provider, and the model it runs (`''` is Claude Code's own default). */
export interface DefaultChoice { provider: DefaultProvider; model: string }

interface Row { id: string; label: string; detail?: string; other?: boolean; disabled?: boolean }
interface Tab { provider: DefaultProvider; label: string; mark: ModelMarkKind; rows: Row[] }

const TAB_ORDER: Array<{ provider: DefaultProvider; label: string; mark: ModelMarkKind }> = [
  { provider: 'claude', label: 'Claude', mark: 'claude' },
  { provider: 'codex', label: 'OpenAI', mark: 'openai' },
  { provider: 'antigravity', label: 'Google', mark: 'antigravity' },
  { provider: 'inkling', label: 'Local', mark: 'inkling' },
  { provider: 'endpoint', label: 'Endpoints', mark: 'endpoint' },
];

/** The saved default, read from the server config the way the New screen reads it. */
export function defaultChoiceFrom(server: {
  defaultProvider?: string; defaultModel?: string; defaultCodexModel?: string; defaultAntigravityModel?: string; defaultEndpointModel?: string;
} | undefined): DefaultChoice {
  switch (server?.defaultProvider) {
    case 'codex': return { provider: 'codex', model: server.defaultCodexModel?.trim() || DEFAULT_CODEX_MODEL_ID };
    case 'antigravity': return { provider: 'antigravity', model: antigravityModelEntry(server.defaultAntigravityModel)?.id ?? DEFAULT_ANTIGRAVITY_PICKER_ID };
    case 'inkling': return { provider: 'inkling', model: INKLING_MODELS[0]?.id ?? '' };
    case 'endpoint': return { provider: 'endpoint', model: server.defaultEndpointModel ?? '' };
    default: return { provider: 'claude', model: server?.defaultModel?.trim() ?? '' };
  }
}

/** The server fields one choice writes; other providers' remembered models stay as they are. */
export function defaultChoiceUpdate(choice: DefaultChoice): Record<string, string> {
  const field = { claude: 'defaultModel', codex: 'defaultCodexModel', antigravity: 'defaultAntigravityModel', endpoint: 'defaultEndpointModel', inkling: null }[choice.provider];
  return { defaultProvider: choice.provider, ...(field ? { [field]: choice.model } : {}) };
}

/**
 * "New sessions start with": the chosen model on a button styled like the
 * composer's, opening the composer picker's provider tabs over a plain list
 * of models. No effort axis: effort is picked per session.
 */
export function DefaultModelPicker({ value, endpoints, disabled, onChange }: {
  value: DefaultChoice;
  endpoints: ClaudeEndpointSetting[];
  disabled?: boolean;
  onChange: (next: DefaultChoice) => void;
}): JSX.Element {
  const claude = useClaudeModels();
  const { data: inkling } = useInklingStatus();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<DefaultProvider>(value.provider);
  const [showOlder, setShowOlder] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const root = useDismiss(open, close);

  const tabs = useMemo<Tab[]>(() => {
    const cliDefault = claude.cliDefaultModel ? claude.models.find((m) => m.id === claude.cliDefaultModel)?.label ?? null : null;
    const rows: Record<DefaultProvider, Row[]> = {
      claude: [
        { id: '', label: 'Claude Code default', detail: cliDefault ? `Runs ${cliDefault} for your account` : undefined },
        ...claude.models.map((m) => ({ id: m.id, label: m.label, other: m.other })),
      ],
      codex: CODEX_MODELS.filter((m) => m.composerSelectable && !m.supersededBy).map((m) => ({ id: m.id, label: m.label, other: m.other })),
      antigravity: ANTIGRAVITY_MODELS.map((m) => ({ id: m.id, label: m.label })),
      inkling: INKLING_MODELS.map((m) => ({
        id: m.id,
        label: m.label.replace(/ \(Local\)$/, ''),
        detail: !inkling?.installed ? 'Inkling is not installed' : inkling.serverReachable ? undefined : 'Model server offline',
        disabled: !inkling?.installed,
      })),
      endpoint: endpoints.filter((e) => e.protocol !== 'openai').map((e) => {
        const option = endpointModelOption(e);
        return { id: e.model, label: option.label, detail: option.detail };
      }),
    };
    return TAB_ORDER.map((tab) => ({ ...tab, rows: rows[tab.provider] }));
  }, [claude, endpoints, inkling]);

  const label = labelFor(value, tabs);
  const viewed = tabs.find((tab) => tab.provider === view) ?? tabs[0];
  const common = viewed.rows.filter((row) => !row.other);
  const older = viewed.rows.filter((row) => row.other);
  const isChosen = (row: Row): boolean => view === value.provider && row.id === value.model;

  const pick = (row: Row): void => {
    if (row.disabled) return;
    onChange({ provider: view, model: row.id });
    setOpen(false);
  };

  const toggle = (): void => {
    if (open) { setOpen(false); return; }
    setView(value.provider);
    setShowOlder(tabs.find((tab) => tab.provider === value.provider)?.rows.some((row) => row.other && row.id === value.model) ?? false);
    setOpen(true);
  };

  return (
    <div ref={root} className="relative max-sm:w-full">
      <PickerTrigger
        icon={<ModelMark kind={TAB_ORDER.find((tab) => tab.provider === value.provider)?.mark ?? 'claude'} size={14} />}
        label={label}
        open={open}
        onClick={toggle}
        ariaLabel={`New sessions start with ${label}. Change`}
        testId="settings-default-model"
        className={`w-full sm:w-[280px] ${disabled ? 'pointer-events-none opacity-50' : ''}`}
      />
      {open && (
        <div
          role="dialog"
          aria-label="Default model for new sessions"
          data-testid="settings-default-model-menu"
          className="absolute right-0 top-full z-40 mt-2 flex w-[480px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[14px] border border-white/[0.11] bg-[var(--color-menu-deep)] shadow-[0_24px_64px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.03)] max-sm:left-0 max-sm:right-auto max-sm:w-full"
        >
          <div className="flex shrink-0 gap-1 border-b border-white/[0.07] px-2 py-2 sm:px-2.5" role="tablist" aria-label="Providers">
            {tabs.map((tab) => {
              const viewing = tab.provider === view;
              const active = tab.provider === value.provider;
              return (
                <button
                  key={tab.provider}
                  type="button"
                  role="tab"
                  aria-selected={viewing}
                  onClick={() => { setView(tab.provider); setShowOlder(false); }}
                  data-testid={`settings-default-tab-${tab.provider}`}
                  className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[10px] font-medium transition-colors cursor-pointer outline-none sm:h-8 sm:flex-row sm:gap-1.5 sm:px-2 sm:py-0 sm:text-[12px] ${
                    viewing
                      ? 'bg-white/[0.10] text-fg ring-1 ring-inset ring-white/[0.08]'
                      : active
                        ? 'text-fg/85 hover:bg-white/[0.05] hover:text-fg'
                        : 'text-fg-3 hover:bg-white/[0.05] hover:text-fg-2'
                  }`}
                >
                  <ModelMark kind={tab.mark} size={14} />
                  <span className="truncate leading-none">{tab.label}</span>
                  {active && <Check size={11} aria-hidden className="hidden shrink-0 text-fg/75 sm:inline" />}
                </button>
              );
            })}
          </div>

          <div className="max-h-[320px] overflow-y-auto overscroll-contain p-1.5 sm:p-2" role="radiogroup" aria-label={`${viewed.label} models`}>
            {viewed.rows.length === 0 && (
              <p className="px-3 py-3 text-[13px] text-fg-3">{view === 'endpoint' ? 'No endpoints that run sessions yet. Add one under Models' : 'No models'}</p>
            )}
            {common.map((row) => <ModelRow key={row.id || 'default'} row={row} chosen={isChosen(row)} onPick={() => pick(row)} />)}
            {showOlder && older.map((row) => <ModelRow key={row.id} row={row} chosen={isChosen(row)} onPick={() => pick(row)} />)}
          </div>

          {older.length > 0 && (
            <div className="border-t border-white/[0.06] px-3.5 py-2.5 sm:px-5">
              <button
                type="button"
                onClick={() => setShowOlder((shown) => !shown)}
                data-testid="settings-default-older"
                className="flex items-center gap-1 rounded py-0.5 text-[11.5px] text-fg-2/85 transition-colors hover:text-fg cursor-pointer outline-none"
              >
                <span>{showOlder ? 'Hide older models' : 'Older models'}</span>
                {showOlder ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ModelRow({ row, chosen, onPick }: { row: Row; chosen: boolean; onPick: () => void }): JSX.Element {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-disabled={row.disabled || undefined}
      onClick={onPick}
      data-testid={`settings-default-option-${row.id || 'claude-default'}`}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors outline-none ${
        row.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-white/[0.05] focus-visible:bg-white/[0.06]'
      } ${chosen ? 'bg-white/[0.06]' : ''}`}
    >
      <span className="min-w-0 flex-1">
        <span className={`block text-[13.5px] ${chosen ? 'font-medium text-fg' : row.other ? 'text-fg-3' : 'text-fg-2'}`}>{row.label}</span>
        {row.detail && <span className="block truncate text-[11.5px] leading-snug text-fg-3">{row.detail}</span>}
      </span>
      <span className="w-3.5 shrink-0">{chosen && <Check size={14} className="text-fg" />}</span>
    </button>
  );
}

function labelFor(value: DefaultChoice, tabs: Tab[]): ReactNode & string {
  const row = tabs.find((tab) => tab.provider === value.provider)?.rows.find((candidate) => candidate.id === value.model);
  if (row) return row.label;
  if (value.provider === 'claude') return value.model ? formatClaudeModelLabel(value.model) : 'Claude Code default';
  if (value.provider === 'codex') return formatCodexModelLabel(value.model);
  if (value.provider === 'endpoint') return value.model || 'Choose an endpoint';
  return value.model;
}
