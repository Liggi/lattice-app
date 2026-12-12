import { type JSX, type ReactNode, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2 } from 'lucide-react';
import { Switch } from '../Feedback/FeedbackSettingsSection';
import { ChatGPTPlanCard } from './ChatGPTPlanCard';
import type { BackgroundJob, BackgroundRoute } from '@/types/config';
import { endpointHost } from '@/constants/claude-endpoint';
import { formatClaudeModelLabel } from '@/constants/claude-models';
import { formatCodexModelLabel } from '@/constants/codex-models';
import { parseJson } from '../../../../utils/json.js';
import { api } from '../../services/api';
import { useClaudeModels } from '../../hooks/useClaudeModels';
import type { AppConfig, ClaudeEndpointSetting } from '../../services/api/types';
import { BTN, BTN_PRIMARY, Disclosure, ErrorText, FormCard, INPUT as SETTINGS_INPUT, LABEL, PickerTrigger, SELECT as SETTINGS_SELECT, Segmented, SettingsGroup, SettingsRow } from './settings-ui';

/**
 * The jobs Settings lists, in the order people meet them. Turn capture is
 * dormant; session summaries and reviews have no surface left that shows
 * them, so their switches would do nothing anyone can see.
 */
const JOBS: Array<{ job: BackgroundJob; name: string; detail?: string }> = [
  { job: 'insights', name: 'Session names' },
  { job: 'projectName', name: 'Project names' },
  { job: 'workerActivity', name: 'Activity lines' },
  { job: 'workerReportSummary', name: 'Report summaries' },
  { job: 'permissionPatterns', name: 'Permission suggestions' },
];

interface PlanStatus { active: string | null; accounts: Array<{ id: string; connected: boolean; paused: string | null; verifiedModel: string | null }> }
interface BackgroundStatus { planStandIn: { since: number; lastUsedAt: number; jobs: BackgroundJob[] } | null; enabled: Partial<Record<BackgroundJob, boolean>> }

/** Which row is open: the default route, one job, or the paused-plan stand-in. */
type Editing = { kind: 'default' } | { kind: 'job'; job: BackgroundJob } | { kind: 'standIn' } | null;

/** On a per-feature row the plan card above already says why, so the row shows only its amber icon. */
const WAITING_ON_SIGN_IN = 'The ChatGPT plan is not signed in; open this to sign in';

const QUIET_BTN = BTN;
const PRIMARY_BTN = BTN_PRIMARY;
const INPUT = SETTINGS_INPUT;
const SELECT = `${SETTINGS_SELECT} block w-full`;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const body = parseJson(await response.text()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

function routeKey(route: BackgroundRoute | null): string {
  if (!route) return '';
  return route.provider === 'endpoint' ? `endpoint:${route.endpointId ?? ''}` : route.provider;
}

type Namer = (id: string | null) => string | null;

/** Names a known Claude or OpenAI model ("Haiku 5.5") from the models this account sees; anything else, such as an endpoint's model, stays its id. */
function modelNamer(claudeModels: Array<{ id: string; label: string }>): Namer {
  return (id) => {
    if (!id) return null;
    const listed = claudeModels.find((model) => model.id === id)?.label;
    if (listed) return listed;
    const claude = formatClaudeModelLabel(id);
    return claude !== id ? claude : formatCodexModelLabel(id);
  };
}

/** Where a route sends calls and with which model, as two lines. */
function describe(route: BackgroundRoute, endpoints: ClaudeEndpointSetting[], planModel: string | null, modelName: Namer): { where: string; model: string | null; missing?: boolean } {
  if (route.provider === 'chatgpt-plan') return { where: 'ChatGPT plan', model: modelName(planModel) };
  if (route.provider === 'anthropic-api') return { where: 'Anthropic API', model: modelName(route.model ?? null) };
  const endpoint = endpoints.find((candidate) => candidate.id === route.endpointId);
  if (!endpoint) return { where: 'Removed endpoint', model: null, missing: true };
  return { where: endpointHost(endpoint.baseUrl), model: modelName(route.model || endpoint.model) };
}

/** Settings → Background: where background calls run, which features make them, and per-job overrides. */
export function BackgroundRouting({ refreshKey, onOpenEndpoints, onPlanChanged }: { refreshKey: number; onOpenEndpoints: () => void; onPlanChanged: () => void }): JSX.Element {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [plan, setPlan] = useState<PlanStatus | null>(null);
  const [status, setStatus] = useState<BackgroundStatus | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [perJobOpen, setPerJobOpen] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { models: claudeModels } = useClaudeModels();

  const refresh = useCallback(async () => {
    const [nextConfig, nextPlan, nextStatus] = await Promise.all([
      api.getConfig(),
      getJson<PlanStatus>('/api/chatgpt-plan/status').catch(() => null),
      getJson<BackgroundStatus>('/api/background/status'),
    ]);
    setConfig(nextConfig); setPlan(nextPlan); setStatus(nextStatus);
  }, []);

  useEffect(() => { void refresh().catch((failure: Error) => setError(failure.message)); }, [refresh, refreshKey]);

  if (!config || !status) {
    return error
      ? <ErrorText>{error}</ErrorText>
      : <p className="flex items-center gap-2 text-[13px] text-fg-3"><Loader2 size={14} className="animate-spin" />Loading</p>;
  }

  const modelName = modelNamer(claudeModels);
  const background = config.backgroundInference ?? { provider: 'anthropic-api' as const };
  const endpoints = config.claudeEndpoints ?? [];
  const account = plan?.accounts.find((candidate) => candidate.id === plan.active);
  const planReady = !!account?.connected && !!account.verifiedModel && account.verifiedModel === background.model;
  const planModel = background.model ?? account?.verifiedModel ?? null;
  const planPaused = !!account?.paused;
  const defaultRoute: BackgroundRoute = background.provider === 'endpoint'
    ? { provider: 'endpoint', endpointId: background.endpointId }
    : { provider: background.provider };
  const standIn = background.whenPlanPaused ?? null;
  const routeOf = (job: BackgroundJob): BackgroundRoute => background.jobs?.[job] ?? defaultRoute;
  const planJobs = JOBS.filter(({ job }) => routeOf(job).provider === 'chatgpt-plan' && status.enabled[job]);
  // Only a feature that is on and routed to the plan uses it; a default nobody inherits does not.
  const usesPlan = planJobs.length > 0;
  // The plan's sign-in shows here only when its jobs are waiting on it, or when asked for from the menu.
  const planNeedsYou = usesPlan && (!account?.connected || planPaused || !planReady);
  const customCount = JOBS.filter(({ job }) => background.jobs?.[job]).length;

  const save = async (update: AppConfig): Promise<void> => {
    await api.updateConfig({ backgroundInference: { ...background, ...update.backgroundInference }, ...(update.generation ? { generation: update.generation } : {}) });
    await refresh();
    setEditing(null);
  };

  const toggle = async (key: string, next: boolean): Promise<void> => {
    setSwitching(key); setError(null);
    try {
      await api.updateConfig({ generation: { [key]: next } });
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save');
    } finally { setSwitching(null); }
  };

  const formProps = { endpoints, planReady, planModel, onOpenEndpoints, onCancel: () => setEditing(null) };
  const standInText = standIn ? describe(standIn, endpoints, planModel, modelName) : null;
  const geminiOn = config.generation?.gemini === true;

  return (
    <>
      {planPaused && planJobs.length > 0 && (
        <p className="flex items-start gap-2 pb-5 text-[13px] text-fg-2" data-testid="plan-paused-notice">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" />
          <span>
            {standInText
              ? `ChatGPT plan paused at its usage limit. Its jobs run on ${standInText.model ? `${standInText.model} (${standInText.where})` : standInText.where} until it resumes`
              : `ChatGPT plan paused at its usage limit, so ${listJobs(planJobs.map(({ name }) => name))} ${planJobs.length === 1 ? 'is' : 'are'} waiting`}
          </span>
        </p>
      )}

      <SettingsGroup title="Default" testId="background-default">
        <RouteRow
          name="Default model"
          route={describe(defaultRoute, endpoints, planModel, modelName)}
          note={defaultRoute.provider === 'chatgpt-plan' && !planReady && !planPaused ? (usesPlan ? 'Signed out' : 'Signed out. No feature that is on uses it') : null}
          open={editing?.kind === 'default'}
          onToggle={() => setEditing(editing?.kind === 'default' ? null : { kind: 'default' })}
        >
          {editing?.kind === 'default' && (
            <RouteForm
              {...formProps}
              title="Default model"
              initial={defaultRoute}
              allowModel={false}
              onSubmit={(route) => save({ backgroundInference: { ...background, ...(route ?? { provider: 'anthropic-api' }), model: background.model } })}
            />
          )}
        </RouteRow>
        {/* Opening the default route while it is on the plan shows the plan's connection under it. */}
        {(editing?.kind === 'default' ? defaultRoute.provider === 'chatgpt-plan' && planReady : planNeedsYou) && <ChatGPTPlanCard embedded onChanged={onPlanChanged} />}
        {usesPlan && (
          <RouteRow
            name="When the plan pauses"
            route={standInText ?? { where: 'Wait until it resumes', model: null, quiet: true }}
            open={editing?.kind === 'standIn'}
            onToggle={() => setEditing(editing?.kind === 'standIn' ? null : { kind: 'standIn' })}
          >
            {editing?.kind === 'standIn' && (
              <RouteForm
                {...formProps}
                title="When the plan pauses"
                initial={standIn}
                allowWait
                allowModel
                onSubmit={(route) => save({ backgroundInference: { ...background, whenPlanPaused: route } })}
              />
            )}
          </RouteRow>
        )}
      </SettingsGroup>

      <div className="pt-7">
        <SettingsGroup title="Features" testId="background-features">
          {JOBS.map(({ job, name }) => (
            <SettingsRow
              key={job}
              label={name}
              testId={`background-feature-${job}`}
              control={<Switch checked={status.enabled[job] === true} disabled={switching !== null} onChange={(next) => void toggle(job, next)} label={name} testId={`background-switch-${job}`} />}
            />
          ))}
          <SettingsRow
            label="Gemini calls"
            testId="background-feature-gemini"
            control={<Switch checked={geminiOn} disabled={switching !== null} onChange={(next) => void toggle('gemini', next)} label="Gemini calls" testId="background-switch-gemini" />}
          />
          <SettingsRow
            label="Check agent questions"
            description="One Anthropic API call per question, sending back one you could not answer from Inbox alone"
            testId="background-feature-questionCheck"
            control={<Switch checked={config.generation?.questionCheck === true} disabled={switching !== null} onChange={(next) => void toggle('questionCheck', next)} label="Check agent questions" testId="background-switch-questionCheck" />}
          />
          <Disclosure
            label="Customise per feature"
            cue={customCount > 0 ? `${customCount} custom` : null}
            open={perJobOpen}
            onToggle={() => setPerJobOpen(!perJobOpen)}
            testId="background-per-job"
            inset
          >
            {JOBS.map(({ job, name }) => {
              const own = background.jobs?.[job];
              const enabled = status.enabled[job] === true;
              const route = routeOf(job);
              const standingIn = planPaused && route.provider === 'chatgpt-plan' && enabled;
              const open = editing?.kind === 'job' && editing.job === job;
              return (
                <RouteRow
                  key={job}
                  name={name}
                  muted={!enabled}
                  route={own ? describe(own, endpoints, planModel, modelName) : { where: 'Same as default', model: null, quiet: true }}
                  note={standingIn ? (standInText ? `On ${standInText.model ?? standInText.where} while the plan is paused` : 'Waiting for the plan') : own?.provider === 'chatgpt-plan' && enabled && !planReady && !planPaused ? WAITING_ON_SIGN_IN : null}
                  open={open}
                  onToggle={() => setEditing(open ? null : { kind: 'job', job })}
                >
                  {open && (
                    <RouteForm
                      {...formProps}
                      title={name}
                      initial={own ?? null}
                      allowDefault
                      allowModel
                      onSubmit={(next) => {
                        const jobs = { ...background.jobs };
                        if (next) jobs[job] = next; else delete jobs[job];
                        return save({ backgroundInference: { ...background, jobs } });
                      }}
                    />
                  )}
                </RouteRow>
              );
            })}
          </Disclosure>
        </SettingsGroup>
      </div>

      {error && <div className="pt-3"><ErrorText>{error}</ErrorText></div>}
    </>
  );
}

function listJobs(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** One route: its name on the left, and on the right the route it runs on, which opens its editor below. */
function RouteRow({ name, route, note, open, onToggle, muted, children }: {
  name: string;
  route: { where: string; model: string | null; quiet?: boolean; missing?: boolean };
  note?: string | null;
  open: boolean;
  onToggle: () => void;
  /** The feature is off, so its route is not in use. */
  muted?: boolean;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div className="py-3" data-testid="background-route-row">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className={`min-w-0 flex-1 basis-40 ${muted ? 'opacity-65' : ''}`}>
          <p className="text-[14px] font-medium text-fg">{name}</p>
          {note && note !== WAITING_ON_SIGN_IN && <p className="mt-0.5 text-[12.5px] text-amber-200/85">{note}</p>}
        </div>
        <PickerTrigger
            icon={note ? <AlertTriangle size={14} className="text-amber-300" aria-label={note} /> : undefined}
            label={<span className={route.missing ? 'text-rose-300' : route.quiet ? 'font-normal text-fg-3' : undefined}>{route.where}</span>}
            detail={route.model}
            open={open}
            onClick={onToggle}
            ariaLabel={`${name}: ${route.where}${route.model ? `, ${route.model}` : ''}. Change`}
            testId="background-route-trigger"
            className={`w-[280px] max-sm:w-full ${muted ? 'opacity-65' : ''}`}
          />
      </div>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

/** Picks a route and model in a card under its row, with a test call before saving. */
function RouteForm({ title, initial, endpoints, planReady, planModel, allowDefault, allowWait, allowModel, enabled, onOpenEndpoints, onCancel, onSubmit }: {
  title: string;
  initial: BackgroundRoute | null;
  endpoints: ClaudeEndpointSetting[];
  planReady: boolean;
  planModel: string | null;
  allowDefault?: boolean;
  allowWait?: boolean;
  allowModel: boolean;
  enabled?: boolean;
  onOpenEndpoints: () => void;
  onCancel: () => void;
  onSubmit: (route: BackgroundRoute | null, enabled: boolean) => Promise<void>;
}): JSX.Element {
  const [choice, setChoice] = useState(routeKey(initial));
  const [model, setModel] = useState(initial?.provider !== 'chatgpt-plan' ? initial?.model ?? '' : '');
  const [runs, setRuns] = useState(enabled ?? true);
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const endpoint = choice.startsWith('endpoint:') ? endpoints.find((candidate) => `endpoint:${candidate.id}` === choice) ?? null : null;
  const route: BackgroundRoute | null = choice === '' ? null
    : choice === 'chatgpt-plan' ? { provider: 'chatgpt-plan' }
    : choice === 'anthropic-api' ? { provider: 'anthropic-api', ...(model.trim() ? { model: model.trim() } : {}) }
    : { provider: 'endpoint', endpointId: endpoint?.id, ...(model.trim() ? { model: model.trim() } : {}) };
  const showModel = allowModel && (choice === 'anthropic-api' || !!endpoint);
  // The plan can be picked before it is ready; its sign-in opens here and Save waits for it.
  const planWaiting = choice === 'chatgpt-plan' && !planReady;

  const test = async (): Promise<void> => {
    if (!route) return;
    setBusy('test'); setResult(null);
    const started = Date.now();
    try {
      const answer = await getJson<{ model: string; text: string }>('/api/background/test', { method: 'POST', body: JSON.stringify({ route }) });
      setResult({ ok: true, text: `${answer.model} answered in ${((Date.now() - started) / 1000).toFixed(1)}s` });
    } catch (failure) {
      setResult({ ok: false, text: failure instanceof Error ? failure.message : 'The test call failed' });
    } finally { setBusy(null); }
  };

  const submit = async (): Promise<void> => {
    setBusy('save'); setResult(null);
    try { await onSubmit(route, runs); } catch (failure) {
      setResult({ ok: false, text: failure instanceof Error ? failure.message : 'Could not save' });
    } finally { setBusy(null); }
  };

  return (
    <div onKeyDown={(event) => { if (event.key === 'Escape') onCancel(); }}>
    <FormCard
      footer={(
        <>
          {route && <button type="button" onClick={() => void test()} disabled={busy !== null} className={`${QUIET_BTN} mr-auto`}>
            {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : 'Test'}
          </button>}
          <button type="button" onClick={onCancel} disabled={busy !== null} className={QUIET_BTN}>Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={busy !== null || (choice.startsWith('endpoint:') && !endpoint) || planWaiting} title={planWaiting ? 'Sign in to the ChatGPT plan and test a model first' : undefined} className={PRIMARY_BTN}>
            {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : 'Save'}
          </button>
        </>
      )}
    >
      {enabled !== undefined && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className={LABEL}>Runs</span>
          <Segmented label={`Whether ${title} runs`} value={runs} options={[[true, 'On'], [false, 'Off']] as const} onChange={setRuns} />
        </div>
      )}
      <div className="space-y-2">
        <label htmlFor="background-route" className={LABEL}>Runs on</label>
        <div className="relative">
        <select id="background-route" value={choice} onChange={(event) => { setChoice(event.target.value); setModel(''); setResult(null); }} disabled={busy !== null} className={SELECT}>
          {allowDefault && <option value="">Same as default</option>}
          {allowWait && <option value="">Wait until the plan resumes</option>}
          <option value="anthropic-api">Anthropic API</option>
          {!allowWait && <option value="chatgpt-plan">ChatGPT plan{planModel ? ` (${planModel})` : ''}</option>}
          {endpoints.map((candidate) => (
            <option key={candidate.id} value={`endpoint:${candidate.id}`}>{endpointHost(candidate.baseUrl)}{candidate.protocol === 'openai' ? ', OpenAI API' : ', Anthropic API'}</option>
          ))}
        </select>
        <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
        </div>
        {endpoints.length === 0 && (
          <p className="text-[12.5px] text-fg-3">
            To use Ollama, LM Studio, OpenRouter or another server, add it under <button type="button" onClick={onOpenEndpoints} className="text-accent hover:underline cursor-pointer">Models</button>
          </p>
        )}
      </div>
      {showModel && (
        <div className="space-y-2">
          <label htmlFor="background-model" className={`${LABEL} flex items-center gap-2`}>
            Model
            <span className="font-normal text-fg-3">Optional</span>
          </label>
          <input
            id="background-model"
            value={model}
            onChange={(event) => { setModel(event.target.value); setResult(null); }}
            placeholder={endpoint ? `${endpoint.model}, the endpoint’s default` : 'The model Lattice picks for this job'}
            autoComplete="off"
            spellCheck={false}
            disabled={busy !== null}
            className={INPUT}
          />
        </div>
      )}
      {planWaiting && <div className="rounded-lg border border-line bg-surface px-4"><ChatGPTPlanCard embedded /></div>}
      {result && (
        <p className={`flex items-start gap-1.5 text-[12.5px] ${result.ok ? 'text-fg-2' : 'text-rose-300'} break-words`}>
          {result.ok && <CheckCircle2 size={14} className="shrink-0 text-emerald-400" />}
          {result.text}
        </p>
      )}
    </FormCard>
    </div>
  );
}
