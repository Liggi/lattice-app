import { type JSX, type MouseEvent, type PointerEvent, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, Gauge } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { ModelMark } from '../Composer/ModelMark';
import { parseJson } from '../../../../utils/json.js';

interface PlanLimit { window: 'session' | 'week' | 'other'; scope: string | null; percentUsed: number; resets: string | null }
type ClaudePlan =
  | { state: 'ok'; limits: PlanLimit[]; checkedAt: number }
  | { state: 'unavailable'; reason: string; checkedAt: number };
interface SpendWindow { usd: number; countedTurns: number; uncountedTurns: number }
/** `limitUsd` is the user's own budget, or null when they set none: the spend then shows alone, with nothing to compare it with. */
interface OpenAIBudget { usd: number | null; limitUsd: number | null; incomplete: boolean }
type GeminiBudget = SpendWindow & { limitUsd: number | null; days: number };
interface GeminiLimit { id: string; group: string; window: 'week' | '5h' | 'other'; percentUsed: number; resetAt: number | null }
type GeminiPlan =
  | { state: 'ok'; limits: GeminiLimit[]; checkedAt: number }
  | { state: 'unavailable'; reason: string; checkedAt: number };
/**
 * `budget` is missing from a server started on code older than the 30-day figure,
 * and `geminiPlan` from one older than the plan reading or one billing a Cloud project.
 */
interface PlanUsage {
  claude: ClaudePlan;
  gemini: { today: SpendWindow; last7Days: SpendWindow; budget?: GeminiBudget };
  geminiPlan?: GeminiPlan;
  geminiMode?: 'plan' | 'api';
  openai?: OpenAIBudget;
}

const POLL_MS = 5 * 60_000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

async function fetchPlanUsage(): Promise<PlanUsage> {
  const response = await fetch('/api/plan-usage');
  if (!response.ok) throw new Error(`plan usage ${response.status}`);
  return parseJson(await response.text()) as PlanUsage;
}

/**
 * The reset moment from the CLI's wording ("Nov 27 at 2:59am", "Nov 27 at 3am"),
 * read in the browser's time zone, or null when the wording is something else.
 */
export function parseResetTime(resets: string, now: Date = new Date()): Date | null {
  const match = /^([A-Za-z]{3})\w* (\d{1,2}) at (\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(resets);
  if (!match) return null;
  const month = MONTHS.indexOf(match[1].toLowerCase());
  if (month < 0) return null;
  const hour = (Number(match[3]) % 12) + (match[5].toLowerCase() === 'pm' ? 12 : 0);
  const date = new Date(now.getFullYear(), month, Number(match[2]), hour, Number(match[4] ?? 0));
  if (date.getTime() < now.getTime() - WEEK_MS) date.setFullYear(date.getFullYear() + 1);
  return date;
}

/** Share of the weekly window already gone, 0–100, or null when the reset can't be read. */
function weekElapsedPercent(limit: PlanLimit, now = Date.now()): number | null {
  if (limit.window !== 'week' || !limit.resets) return null;
  const reset = parseResetTime(limit.resets);
  if (!reset) return null;
  return Math.min(100, Math.max(0, ((now - (reset.getTime() - WEEK_MS)) / WEEK_MS) * 100));
}

/** Pace counts once a tenth of the window is gone; before that a few percent used says nothing about the week. */
const PACE_FROM_PERCENT = 10;

/**
 * One rule for every limit: grey while it lasts until the reset at the pace so
 * far, amber when it would run out before the reset, rose when it is used up
 * or would run out soon: within a day for a weekly limit, half an hour for a
 * 5-hour one (`soon`, as a share of the window). Pace is judged once a tenth
 * of the window is gone.
 */
function tone(percent: number, pace?: number | null, soon = 100 / 7): { text: string; fill: string } {
  const rose = { text: 'text-rose-300', fill: 'bg-rose-400' };
  if (percent >= 100) return rose;
  if (pace != null && pace >= PACE_FROM_PERCENT && percent > pace) {
    const windowLeftAtRunOut = (pace * 100) / percent - pace;
    return windowLeftAtRunOut < soon ? rose : { text: 'text-amber-400', fill: 'bg-amber-400' };
  }
  return { text: 'text-fg', fill: 'bg-fg-2' };
}

/** The CLI's reset wording, without the time zone when it is the browser's own. */
function resetText(resets: string): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return resets.replace(` (${zone})`, '');
}

function usd(value: number): string {
  if (value === 0) return '$0';
  return value >= 10 ? `$${Math.round(value).toLocaleString('en-US')}` : `$${value.toFixed(2)}`;
}

/** "Nov 27 at 2:59am" as "Thu 3am" in the browser's zone, or the CLI's wording when it can't be read. */
function shortReset(resets: string): string {
  const date = parseResetTime(resets);
  if (!date) return resetText(resets);
  const rounded = new Date(Math.round(date.getTime() / 3_600_000) * 3_600_000);
  const day = rounded.toLocaleDateString('en-GB', { weekday: 'short' });
  const hour = rounded.getHours();
  return `${day} ${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
}

/** When a limit runs out at the pace so far, or null when it lasts until the reset or it is too early to judge. */
function runOutFrom(percentUsed: number, resetAt: number, span: number, now: number): Date | null {
  const start = resetAt - span;
  if (percentUsed <= 0 || percentUsed >= 100 || ((now - start) / span) * 100 < PACE_FROM_PERCENT) return null;
  const at = start + ((now - start) * 100) / percentUsed;
  return at < resetAt ? new Date(at) : null;
}

/** When the limit runs out at the pace so far, or null when it lasts until the reset. */
function runOutAt(limit: PlanLimit, now = Date.now()): Date | null {
  const reset = limit.resets ? parseResetTime(limit.resets) : null;
  return reset ? runOutFrom(limit.percentUsed, reset.getTime(), WEEK_MS, now) : null;
}

function shortTime(date: Date): string {
  const day = date.toLocaleDateString('en-GB', { weekday: 'short' });
  const hour = date.getHours();
  return `${day} ${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
}

/** A time within the next few hours, "9:40pm", for 5-hour limits. */
function clockTime(date: Date): string {
  const hour = date.getHours();
  const minutes = date.getMinutes();
  return `${hour % 12 || 12}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}${hour < 12 ? 'am' : 'pm'}`;
}

const windowMs = (limit: GeminiLimit): number => (limit.window === '5h' ? FIVE_HOURS_MS : WEEK_MS);

/** Share of a Gemini limit's window already gone, 0–100, or null when agy gives no reset. */
function geminiElapsedPercent(limit: GeminiLimit, now = Date.now()): number | null {
  if (limit.window === 'other' || limit.resetAt == null) return null;
  const span = windowMs(limit);
  return Math.min(100, Math.max(0, ((now - (limit.resetAt - span)) / span) * 100));
}

/** The pace tone for a Gemini limit: rose within a day of running out for the week, half an hour for the 5-hour limit. */
function geminiTone(limit: GeminiLimit): { text: string; fill: string } {
  return tone(limit.percentUsed, geminiElapsedPercent(limit), limit.window === '5h' ? 10 : 100 / 7);
}

/** When a Gemini limit runs out at the pace so far, or null when it lasts until the reset. */
function geminiRunOutAt(limit: GeminiLimit, now = Date.now()): Date | null {
  return limit.resetAt == null || limit.window === 'other' ? null : runOutFrom(limit.percentUsed, limit.resetAt, windowMs(limit), now);
}

/** The Gemini Models weekly and 5-hour limits, and every other model group agy reports. */
function geminiLimits(plan: GeminiPlan | undefined): { weekly: GeminiLimit | null; fiveHour: GeminiLimit | null; others: GeminiLimit[] } {
  const limits = plan?.state === 'ok' ? plan.limits : [];
  const mainGroup = limits.find((l) => /gemini/i.test(l.group))?.group ?? limits[0]?.group;
  const main = limits.filter((l) => l.group === mainGroup);
  return {
    weekly: main.find((l) => l.window === 'week') ?? null,
    fiveHour: main.find((l) => l.window === '5h') ?? null,
    others: limits.filter((l) => l.group !== mainGroup),
  };
}

/** The Gemini plan reading when Lattice uses the plan, or undefined when it bills the API or the server predates the reading. */
function geminiPlanOf(data: PlanUsage): GeminiPlan | undefined {
  return data.geminiMode === 'api' ? undefined : data.geminiPlan;
}

/**
 * The same rule for the Gemini budget: rose once spent, amber when the last
 * seven days' rate would pass it over the budget period, grey otherwise.
 */
function budgetTone(gemini: PlanUsage['gemini'], b: GeminiBudget): { text: string; stroke: string; fill: string } {
  if (b.limitUsd == null) return { text: 'text-fg', stroke: 'stroke-fg-2', fill: 'bg-fg-2' };
  if (b.usd >= b.limitUsd) return { text: 'text-rose-300', stroke: 'stroke-rose-400', fill: 'bg-rose-400' };
  if ((gemini.last7Days.usd / 7) * b.days > b.limitUsd) return { text: 'text-amber-400', stroke: 'stroke-amber-400', fill: 'bg-amber-400' };
  return { text: 'text-fg', stroke: 'stroke-fg-2', fill: 'bg-fg-2' };
}

type Tone = 'calm' | 'amber' | 'rose';

/** A tone class from `tone` or `budgetTone` as calm, amber or rose. */
const toneOf = (text: string): Tone => (text === 'text-rose-300' ? 'rose' : text === 'text-amber-400' ? 'amber' : 'calm');

const METER_FILL: Record<Tone, string> = { calm: 'bg-fg-3', amber: 'bg-amber-400', rose: 'bg-rose-400' };
const MARK_TEXT: Record<Tone, string> = { calm: 'text-fg-2', amber: 'text-amber-400', rose: 'text-rose-300' };

interface Meter { percent: number; tone: Tone }

/**
 * A logo beside one short bar per limit, the main limit on top: grey while
 * each limit lasts, the logo and the bar that runs out in its tone. Any use
 * at all shows at least a 3px stub, so a few percent never reads as empty.
 */
function MeterMark({ kind, meters, unreadable = false }: { kind: 'claude' | 'antigravity' | 'openai'; meters: Meter[]; unreadable?: boolean }): JSX.Element {
  const worst = meters.find((m) => m.tone === 'rose') ?? meters.find((m) => m.tone === 'amber');
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={unreadable ? 'text-fg-3 opacity-60' : MARK_TEXT[worst?.tone ?? 'calm']}><ModelMark kind={kind} size={14} /></span>
      {meters.length > 0 && (
        <span className="flex w-6 sm:w-[30px] flex-col gap-1" aria-hidden>
          {meters.map((m, i) => (
            <span key={i} data-meter={m.tone} className="block h-[3px] w-full rounded-full bg-line">
              {m.percent > 0 && <span className={`block h-full rounded-full ${METER_FILL[m.tone]}`} style={{ width: `${Math.min(100, m.percent)}%`, minWidth: 3 }} />}
            </span>
          ))}
        </span>
      )}
      {unreadable && <AlertTriangle size={11} className="text-fg-3" aria-hidden />}
    </span>
  );
}

type Verdict = { text: string; color: string; limit?: PlanLimit };
const AMBER = 'text-amber-400';
const ROSE = 'text-rose-300';
const CALM = 'text-fg-2';

function VerdictLine({ v }: { v: Verdict }): JSX.Element {
  return <p className={`text-xs leading-4 ${v.color === CALM || v.color === 'text-fg' ? CALM : `${v.color} font-medium`}`}>{v.text}</p>;
}

/** When the Claude plan runs out: the first limit to run out at this pace, or that it lasts. */
function claudeVerdict(main: PlanLimit | null, fable: PlanLimit | null): Verdict {
  const limits = [main, fable].filter((l): l is PlanLimit => Boolean(l));
  const name = (l: PlanLimit) => (l === main ? '' : `${l.scope} `);
  const usedUp = limits.find((l) => l.percentUsed >= 100);
  if (usedUp) return { text: `${usedUp === main ? 'Used up' : `${usedUp.scope} used up`} until ${usedUp.resets ? shortReset(usedUp.resets) : 'the reset'}`, color: ROSE, limit: usedUp };
  const first = limits.map((l) => ({ l, at: runOutAt(l) })).filter((x) => x.at).sort((a, b) => a.at!.getTime() - b.at!.getTime())[0];
  if (first) return { text: `${name(first.l) ? `${name(first.l)}runs out` : 'Runs out'} ${shortTime(first.at!)}`, color: tone(first.l.percentUsed, weekElapsedPercent(first.l)).text, limit: first.l };
  return { text: 'Lasts until the reset', color: CALM };
}

/** When the Gemini plan runs out: a used-up limit, the first to run out at this pace, or that it lasts. */
function geminiPlanVerdict(weekly: GeminiLimit | null, fiveHour: GeminiLimit | null): Verdict & { gemini?: GeminiLimit } {
  const when = (l: GeminiLimit, at: Date) => (l.window === '5h' ? clockTime(at) : shortTime(at));
  const usedUp = weekly && weekly.percentUsed >= 100 ? weekly : fiveHour && fiveHour.percentUsed >= 100 ? fiveHour : null;
  if (usedUp) {
    const until = usedUp.resetAt != null ? when(usedUp, new Date(usedUp.resetAt)) : 'the reset';
    return { text: `${usedUp === fiveHour ? '5-hour used up' : 'Used up'} until ${until}`, color: ROSE, gemini: usedUp };
  }
  const first = [weekly, fiveHour]
    .filter((l): l is GeminiLimit => Boolean(l))
    .map((l) => ({ l, at: geminiRunOutAt(l) }))
    .filter((x): x is { l: GeminiLimit; at: Date } => x.at != null)
    .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
  if (first) {
    const back = first.l === fiveHour && first.l.resetAt != null ? `, resets ${clockTime(new Date(first.l.resetAt))}` : '';
    return { text: `${first.l === fiveHour ? '5-hour runs out' : 'Runs out'} ${when(first.l, first.at)}${back}`, color: geminiTone(first.l).text, gemini: first.l };
  }
  return { text: 'Lasts until the reset', color: CALM };
}

function geminiVerdict(gemini: PlanUsage['gemini'], b: GeminiBudget): Verdict {
  if (b.limitUsd != null && b.usd >= b.limitUsd) return { text: `Over ${usd(b.limitUsd)} in the last ${b.days} days`, color: ROSE };
  return { text: `On pace for ${usd((gemini.last7Days.usd / 7) * b.days)} over ${b.days} days`, color: budgetTone(gemini, b).text };
}

const BAR_FILL: Record<string, string> = { [AMBER]: 'bg-amber-400', [ROSE]: 'bg-rose-400' };

/**
 * A limit's bar, with a mark at how much of its window has gone when that is
 * known: a bar past its mark is using the limit faster than the window passes.
 */
function QuietBar({ percent, color, elapsed, windowName }: { percent: number; color?: string; elapsed?: number | null; windowName?: string }): JSX.Element {
  const title = elapsed != null && windowName ? `${Math.round(elapsed)}% of the ${windowName} gone` : undefined;
  return (
    <div className="relative h-1 w-full rounded-full bg-surface-2" title={title} data-elapsed={elapsed != null ? Math.round(elapsed) : undefined}>
      <div className={`h-full rounded-full ${(color && BAR_FILL[color]) || 'bg-fg-3'}`} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
      {elapsed != null && <div className="absolute -top-0.5 -bottom-0.5 w-px bg-fg-2" style={{ left: `calc(${Math.min(100, Math.max(0, elapsed))}% - 0.5px)` }} data-testid="pace-mark" />}
    </div>
  );
}

function Row({ label, percent, value, color, elapsed, windowName }: { label: string; percent: number; value: string; color?: string; elapsed?: number | null; windowName?: string }): JSX.Element {
  return (
    <>
      <span className="text-fg-3">{label}</span>
      <QuietBar percent={percent} color={color} elapsed={elapsed} windowName={windowName} />
      <span className="text-right tabular-nums text-fg-2">{value}</span>
    </>
  );
}

function Heading({ title, aside }: { title: string; aside?: string | null }): JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[13px] font-medium text-fg">{title}</span>
      {aside && <span className="text-[11px] text-fg-3">{aside}</span>}
    </div>
  );
}

/** A model group's name short enough for a bar label: "Claude and GPT models" as "Claude, GPT". */
const groupLabel = (group: string): string => group.replace(/\s+models$/i, '').replace(/\s+and\s+/gi, ', ');

/** The Gemini plan's weekly and 5-hour limits, and the weekly limit of any other model group once it has been used. */
function GeminiPlanSection({ plan, grid }: { plan: GeminiPlan; grid: string }): JSX.Element {
  const { weekly, fiveHour, others } = geminiLimits(plan);
  const v = geminiPlanVerdict(weekly, fiveHour);
  const usedGroups = [...new Set(others.filter((l) => l.percentUsed > 0).map((l) => l.group))]
    .map((group) => others.find((l) => l.group === group && l.window === 'week'))
    .filter((l): l is GeminiLimit => Boolean(l));
  return (
    <>
      <Heading title="Gemini plan" aside={weekly?.resetAt != null && !(v.gemini === weekly && weekly.percentUsed >= 100) ? `${fiveHour ? 'Weekly resets' : 'Resets'} ${shortTime(new Date(weekly.resetAt))}` : null} />
      {plan.state !== 'ok' ? (
        <p className="text-xs text-fg-3">Couldn't read the plan: {plan.reason}</p>
      ) : (
        <>
          <VerdictLine v={v} />
          <div className={grid}>
            {weekly && <Row label="Weekly" percent={weekly.percentUsed} value={`${weekly.percentUsed}%`} color={v.gemini === weekly ? v.color : undefined} elapsed={geminiElapsedPercent(weekly)} windowName="week" />}
            {fiveHour && <Row label="5-hour" percent={fiveHour.percentUsed} value={`${fiveHour.percentUsed}%`} color={v.gemini === fiveHour ? v.color : undefined} elapsed={geminiElapsedPercent(fiveHour)} windowName="5 hours" />}
            {usedGroups.map((l) => <Row key={l.group} label={groupLabel(l.group)} percent={l.percentUsed} value={`${l.percentUsed}%`} />)}
          </div>
        </>
      )}
    </>
  );
}

const spendDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** The spend against the user's budget, or null with no budget to compare it with, or no estimate. */
function openAIMeter(budget: OpenAIBudget): Meter | null {
  if (budget.usd === null || budget.limitUsd == null) return null;
  return { percent: 100 * budget.usd / budget.limitUsd, tone: budget.usd >= budget.limitUsd ? 'rose' : 'calm' };
}

function OpenAISection({ budget }: { budget: OpenAIBudget }): JSX.Element {
  const meter = openAIMeter(budget);
  return (
    <>
      <Heading title="OpenAI API spend" aside="Lattice estimate" />
      {budget.usd !== null && budget.limitUsd == null ? (
        <p className="text-xs tabular-nums text-fg-2" data-testid="openai-spend-alone">{spendDollars.format(budget.usd)} so far</p>
      ) : meter && budget.usd !== null && budget.limitUsd != null ? (
        <div
          className="grid grid-cols-[auto_1fr_auto] items-center gap-3 text-xs tabular-nums"
          role="progressbar" aria-label="OpenAI API spending" aria-valuemin={0} aria-valuemax={budget.limitUsd}
          aria-valuenow={Math.min(budget.usd, budget.limitUsd)} aria-valuetext={`${spendDollars.format(budget.usd)} of ${usd(budget.limitUsd)}`}
        >
          <span className={MARK_TEXT[meter.tone]}>{spendDollars.format(budget.usd)}</span>
          <QuietBar percent={meter.percent} color={MARK_TEXT[meter.tone]} />
          <span className="text-fg-3">{usd(budget.limitUsd)} budget</span>
        </div>
      ) : <p className="text-xs text-fg-3">Couldn't read Codex API usage</p>}
      {budget.usd !== null && budget.incomplete && <p className="text-[11px] text-fg-3">Some requests not counted</p>}
    </>
  );
}

const GRID = 'grid grid-cols-[4.5rem_1fr_3rem] items-center gap-x-3 gap-y-2 text-xs';

/** The Claude plan's weekly limit, the main one first. */
function claudeLimits(data: PlanUsage): { main: PlanLimit | null; fable: PlanLimit | null } {
  const limits = data.claude.state === 'ok' ? data.claude.limits : [];
  const main = limits.find((l) => l.window === 'week' && (!l.scope || /^all models$/i.test(l.scope))) ?? limits[0] ?? null;
  const fable = limits.find((l) => l !== main && l.window === 'week') ?? null;
  return { main, fable };
}

function ClaudeSection({ data }: { data: PlanUsage }): JSX.Element {
  const { main, fable } = claudeLimits(data);
  const cv = claudeVerdict(main, fable);
  return (
    <>
      <Heading title="Claude plan" aside={main?.resets && !(cv.limit === main && main.percentUsed >= 100) ? `Resets ${shortReset(main.resets)}` : null} />
      {data.claude.state !== 'ok' ? (
        <p className="text-xs text-fg-3">Couldn't read the plan: {data.claude.reason}</p>
      ) : (
        <>
          <VerdictLine v={cv} />
          <div className={GRID}>
            {main && <Row label="All models" percent={main.percentUsed} value={`${main.percentUsed}%`} color={cv.limit === main ? cv.color : undefined} elapsed={weekElapsedPercent(main)} windowName="week" />}
            {fable && <Row label={fable.scope ?? 'Other'} percent={fable.percentUsed} value={`${fable.percentUsed}%`} color={cv.limit === fable ? cv.color : undefined} elapsed={weekElapsedPercent(fable)} windowName="week" />}
          </div>
        </>
      )}
    </>
  );
}

function GeminiSection({ data }: { data: PlanUsage }): JSX.Element {
  const plan = geminiPlanOf(data);
  if (plan) return <GeminiPlanSection plan={plan} grid={GRID} />;
  const b = data.gemini.budget;
  const gv = b ? geminiVerdict(data.gemini, b) : null;
  const all = b ? b.countedTurns + b.uncountedTurns : 0;
  const missing = b && all > 0 ? Math.round((b.uncountedTurns / all) * 100) : 0;
  return (
    <>
      <Heading title="Gemini API" aside={b ? (b.limitUsd != null ? `${usd(b.limitUsd)} over ${b.days} days` : `Last ${b.days} days`) : null} />
      {!b || !gv ? (
        <p className="text-xs text-fg-3">The 30-day figure needs a server restart</p>
      ) : (
        <>
          <VerdictLine v={gv} />
          {b.limitUsd != null
            ? <div className={GRID}><Row label="Spent" percent={(b.usd / b.limitUsd) * 100} value={usd(b.usd)} color={gv.color} /></div>
            : <p className="text-xs tabular-nums text-fg-2" data-testid="gemini-spend-alone">{usd(b.usd)} spent</p>}
          <p className="text-[11px] leading-4 text-fg-3">Estimated{missing > 0 ? `, ${missing}% of turns not counted` : ''}</p>
        </>
      )}
    </>
  );
}

function PaceKey({ className = '' }: { className?: string }): JSX.Element {
  return (
    <p className={`flex items-center gap-2 text-[11px] leading-4 text-fg-3 ${className}`}>
      <span className="inline-block h-2.5 w-px bg-fg-2" aria-hidden />
      Time gone in each limit's window
    </p>
  );
}

/** Every provider's figures in one panel, for the phone menu's Usage row. */
function Panel({ data }: { data: PlanUsage }): JSX.Element {
  return (
    <div className="px-3.5 py-3.5">
      <div className="space-y-3"><ClaudeSection data={data} /></div>
      <div className="mt-4 space-y-3 border-t border-line/60 pt-4"><GeminiSection data={data} /></div>
      {(claudeHasPaceMark(data) || geminiHasPaceMark(data)) && <PaceKey className="mt-4" />}
      {data.openai && <div className="mt-4 space-y-3 border-t border-line/60 pt-4"><OpenAISection budget={data.openai} /></div>}
    </div>
  );
}

/** Whether the Claude section draws a pace mark, so its key only shows when there is something to explain. */
function claudeHasPaceMark(data: PlanUsage): boolean {
  return data.claude.state === 'ok' && data.claude.limits.some((l) => weekElapsedPercent(l) != null);
}

function geminiHasPaceMark(data: PlanUsage): boolean {
  const { weekly, fiveHour } = geminiLimits(geminiPlanOf(data));
  return [weekly, fiveHour].some((l) => l != null && geminiElapsedPercent(l) != null);
}

type Provider = 'claude' | 'gemini' | 'openai';
const MARK_KIND: Record<Provider, 'claude' | 'antigravity' | 'openai'> = { claude: 'claude', gemini: 'antigravity', openai: 'openai' };

/** One provider's header meter: its bars and what a screen reader says for them. `unreadable` dims it; a spend with no budget has no bar but reads fine. */
interface ProviderMeter { provider: Provider; meters: Meter[]; label: string; unreadable: boolean }

function providerMeters(data: PlanUsage): ProviderMeter[] {
  const { main, fable } = claudeLimits(data);
  const claudeMeters: Meter[] = [main, fable]
    .filter((l): l is PlanLimit => Boolean(l))
    .map((l) => ({ percent: l.percentUsed, tone: toneOf(tone(l.percentUsed, weekElapsedPercent(l)).text) }));
  const budget = data.gemini.budget;
  const plan = geminiPlanOf(data);
  const { weekly, fiveHour } = geminiLimits(plan);
  const geminiMeters: Meter[] = plan
    ? [weekly, fiveHour].filter((l): l is GeminiLimit => Boolean(l)).map((l) => ({ percent: l.percentUsed, tone: toneOf(geminiTone(l).text) }))
    : budget && budget.limitUsd != null ? [{ percent: (budget.usd / budget.limitUsd) * 100, tone: toneOf(budgetTone(data.gemini, budget).text) }] : [];
  const geminiLabel = plan
    ? (geminiMeters.length > 0
      ? [weekly ? `Gemini weekly ${weekly.percentUsed}% used` : null, fiveHour ? `5-hour ${fiveHour.percentUsed}% used` : null].filter(Boolean).join(', ')
      : 'Gemini plan unreadable')
    : budget ? (budget.limitUsd != null ? `Gemini ${usd(budget.usd)} of ${usd(budget.limitUsd)} estimated` : `Gemini ${usd(budget.usd)} estimated in the last ${budget.days} days`) : 'Gemini 30-day figure unavailable';
  const result: ProviderMeter[] = [
    {
      provider: 'claude',
      meters: claudeMeters,
      unreadable: claudeMeters.length === 0,
      label: [main ? `Claude all models ${main.percentUsed}% used` : 'Claude plan unreadable', fable ? `${fable.scope} ${fable.percentUsed}% used` : null].filter(Boolean).join(', '),
    },
    { provider: 'gemini', meters: geminiMeters, label: geminiLabel, unreadable: plan ? geminiMeters.length === 0 : !budget },
  ];
  if (data.openai) {
    const openai = openAIMeter(data.openai);
    result.push({
      provider: 'openai',
      meters: openai ? [openai] : [],
      unreadable: data.openai.usd === null,
      label: data.openai.usd === null ? 'OpenAI API spend unavailable'
        : `OpenAI API ${spendDollars.format(data.openai.usd)}${data.openai.limitUsd != null ? ` of ${usd(data.openai.limitUsd)}` : ''} estimated${data.openai.incomplete ? ', some requests not counted' : ''}`,
    });
  }
  return result;
}

/** All providers' marks in one row with one label, for the phone menu's Usage row. */
function usageMeters(data: PlanUsage): { marks: JSX.Element; label: string } {
  const all = providerMeters(data);
  return {
    marks: <>{all.map((p) => <MeterMark key={p.provider} kind={MARK_KIND[p.provider]} meters={p.meters} unreadable={p.unreadable} />)}</>,
    label: all.map((p) => p.label).join(', '),
  };
}

/** One provider's popover body: its own section, with the pace key when it draws a pace mark. */
function ProviderPanel({ data, provider }: { data: PlanUsage; provider: Provider }): JSX.Element {
  const paceKey = provider === 'claude' ? claudeHasPaceMark(data) : provider === 'gemini' ? geminiHasPaceMark(data) : false;
  return (
    <div className="space-y-3 px-3.5 py-3.5">
      {provider === 'claude' ? <ClaudeSection data={data} /> : provider === 'gemini' ? <GeminiSection data={data} /> : data.openai ? <OpenAISection budget={data.openai} /> : null}
      {paceKey && <PaceKey className="pt-1" />}
    </div>
  );
}

/** The marks shown while usage loads or when it can't be fetched: the logos alone, dimmed, with no bars to misread. */
function PendingMarks({ failed }: { failed: boolean }): JSX.Element {
  return (
    <>
      <MeterMark kind="claude" meters={[]} unreadable={failed} />
      <MeterMark kind="antigravity" meters={[]} unreadable={failed} />
    </>
  );
}

/** What the popover and phone row say when the usage request itself failed. */
function LoadError({ retry, retrying }: { retry: () => void; retrying: boolean }): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-3 text-xs">
      <span className="text-fg-2">Couldn't load usage right now</span>
      <button type="button" onClick={retry} disabled={retrying} className="rounded px-1.5 py-0.5 text-accent hover:bg-surface-2 disabled:text-fg-3">{retrying ? 'Retrying…' : 'Retry'}</button>
    </div>
  );
}

const LOADING_LABEL = 'Usage loading';
const FAILED_LABEL = "Usage couldn't be loaded";

/** Phone menu row: the marks beside "Usage"; tapping the row shows the figures inline beneath it. */
export function PlanUsageMenuRow({ open, onToggle, className }: { open: boolean; onToggle: () => void; className: string }): JSX.Element | null {
  const { data, error, refetch, isFetching } = useQuery({ queryKey: ['plan-usage'], queryFn: fetchPlanUsage, refetchInterval: POLL_MS, staleTime: POLL_MS });
  const { marks, label } = data ? usageMeters(data) : { marks: <PendingMarks failed={Boolean(error)} />, label: error ? FAILED_LABEL : LOADING_LABEL };
  return (
    <>
      <button type="button" data-testid="plan-usage" aria-expanded={open} aria-label={`Usage: ${label}`} onClick={onToggle} disabled={!data && !error} className={`${className} justify-between`}>
        <span className="flex items-center gap-3"><Gauge size={16} />Usage</span>
        <span className="flex items-center gap-2.5">{marks}<ChevronDown size={14} className={`-ml-1 text-fg-3 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden /></span>
      </button>
      {open && (data || error) && <div className="-mx-0.5">{data ? <Panel data={data} /> : <LoadError retry={() => void refetch()} retrying={isFetching} />}</div>}
    </>
  );
}

/** The strongest tone the usage marks show, for a phone menu icon that stands in for them: rose, amber, or null while all are grey. */
export function usePlanUsageAlert(): 'rose' | 'amber' | null {
  const { data } = useQuery({ queryKey: ['plan-usage'], queryFn: fetchPlanUsage, refetchInterval: POLL_MS, staleTime: POLL_MS });
  return data ? planUsageAlert(data) : null;
}

export function planUsageAlert(data: PlanUsage): 'rose' | 'amber' | null {
  if (data.openai && openAIMeter(data.openai)?.tone === 'rose') return 'rose';
  const tones = (data.claude.state === 'ok' ? data.claude.limits.filter((l) => l.window === 'week') : []).map((l) => tone(l.percentUsed, weekElapsedPercent(l)).text);
  const plan = geminiPlanOf(data);
  if (plan) {
    const { weekly, fiveHour } = geminiLimits(plan);
    for (const l of [weekly, fiveHour]) if (l) tones.push(geminiTone(l).text);
  } else if (data.gemini.budget) tones.push(budgetTone(data.gemini, data.gemini.budget).text);
  return tones.includes('text-rose-300') ? 'rose' : tones.includes('text-amber-400') ? 'amber' : null;
}

/**
 * The header's usage meters, one button per provider, each with its own
 * popover. Hovering a meter opens its popover and moving to the next one
 * switches straight to that one; a click pins it open until it is dismissed
 * or another meter is clicked.
 */
export function PlanUsageControl({ align = 'end' }: { align?: 'start' | 'end' }): JSX.Element | null {
  const { data, error, refetch, isFetching } = useQuery({ queryKey: ['plan-usage'], queryFn: fetchPlanUsage, refetchInterval: POLL_MS, staleTime: POLL_MS });
  const [open, setOpen] = useState<Provider | 'error' | null>(null);
  const pinned = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const escaped = useRef(false);
  if (!data && !error) {
    return <span data-testid="plan-usage" aria-label={LOADING_LABEL} className="flex items-center gap-4 h-11 px-0.5"><PendingMarks failed={false} /></span>;
  }

  const cancelClose = () => { if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; } };
  const hoverOpen = (key: Provider | 'error') => () => {
    cancelClose();
    if (!pinned.current) setOpen(key);
  };
  const hoverClose = () => { if (!pinned.current) closeTimer.current = setTimeout(() => setOpen(null), 150); };
  const mouseOnly = (handler: () => void) => (event: PointerEvent) => { if (event.pointerType === 'mouse') handler(); };

  const item = (key: Provider | 'error', label: string, trigger: JSX.Element, body: JSX.Element, width: string) => {
    const isOpen = open === key;
    const onOpenChange = (next: boolean) => {
      cancelClose();
      if (next) { setOpen(key); return; }
      // Another meter may already have taken over; closing this one must not close it.
      pinned.current = false;
      setOpen((current) => (current === key ? null : current));
    };
    const onTriggerClick = (event: MouseEvent) => {
      // Open from hovering: the click pins it rather than closing it.
      if (isOpen && !pinned.current) { event.preventDefault(); pinned.current = true; return; }
      pinned.current = !isOpen;
    };
    return (
      <Popover key={key} open={isOpen} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid={`plan-usage-${key}`}
            aria-label={label}
            onClick={onTriggerClick}
            onPointerEnter={mouseOnly(hoverOpen(key))}
            onPointerLeave={mouseOnly(hoverClose)}
            className="flex items-center h-11 px-0.5 rounded-md cursor-pointer touch-manipulation"
          >
            {trigger}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align={align}
          sideOffset={6}
          onPointerEnter={mouseOnly(cancelClose)}
          onPointerLeave={mouseOnly(hoverClose)}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={() => { escaped.current = true; }}
          // Focus goes back to the meter only after Escape: after a hover it would land on the
          // meter just left, pulling focus out of the next popover and closing it.
          onCloseAutoFocus={(event) => { if (!escaped.current) event.preventDefault(); escaped.current = false; }}
          className={`${width} max-w-[calc(100vw-24px)] max-h-[var(--radix-popover-content-available-height)] p-0 shadow-none z-[100] overflow-y-auto data-[state=closed]:animate-none`}
        >
          {body}
        </PopoverContent>
      </Popover>
    );
  };

  if (!data) {
    return (
      <span data-testid="plan-usage" className="flex items-center">
        {item('error', FAILED_LABEL, <span className="flex items-center gap-4"><PendingMarks failed /></span>, <LoadError retry={() => void refetch()} retrying={isFetching} />, 'w-auto')}
      </span>
    );
  }

  return (
    <span data-testid="plan-usage" className="flex items-center gap-3">
      {providerMeters(data).map((p) => item(
        p.provider,
        p.label,
        <MeterMark kind={MARK_KIND[p.provider]} meters={p.meters} unreadable={p.unreadable} />,
        <ProviderPanel data={data} provider={p.provider} />,
        'w-72',
      ))}
    </span>
  );
}
