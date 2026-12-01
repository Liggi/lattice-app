import type React from 'react';
import { Children, createContext, type JSX, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, CircleDashed, Loader2, MoreHorizontal } from 'lucide-react';

/** Shared look for every Settings section: titled cards of rows, three button roles, one menu. */

/** Secondary: the everyday button. */
export const BTN = 'settings-btn inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-line-2 bg-surface-2 px-2.5 text-[13px] font-medium text-fg hover:border-white/20 hover:bg-[#34302e] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-surface-2';
/** Primary: at most one per page, only when an action is needed now. */
export const BTN_PRIMARY = 'inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#ece9e6] px-3 text-[13px] font-medium text-[#1c1917] hover:bg-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
/** Destructive, for a confirmation the user has already asked for. */
export const BTN_DANGER = 'settings-btn inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-line-2 bg-surface-2 px-2.5 text-[13px] font-medium text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
/** A 28px square icon button: copy, more. */
export const ICON_BTN = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-3 hover:bg-surface-2 hover:text-fg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const INPUT = 'h-8 w-full min-w-0 rounded-md border border-line-2 bg-surface-2 px-2.5 text-[12.5px] font-mono text-fg placeholder:font-sans placeholder:text-fg-3 focus:outline-none focus:border-accent disabled:opacity-50';
export const SELECT = 'h-8 min-w-0 appearance-none rounded-md border border-line-2 bg-surface-2 pl-2.5 pr-8 text-[13px] text-fg cursor-pointer focus:outline-none focus:border-accent disabled:opacity-50 disabled:cursor-not-allowed';
export const LABEL = 'text-[12.5px] font-medium text-fg-2';

/** Where the page header keeps a section's one page-level action, such as Add endpoint. */
export const SettingsHeaderSlot = createContext<HTMLElement | null>(null);

/** Puts a section's page-level action on the page header's row, or above the section when there is no header. */
export function HeaderAction({ children }: { children: ReactNode }): JSX.Element {
  const slot = useContext(SettingsHeaderSlot);
  return slot ? createPortal(children, slot) : <div className="flex justify-end pb-3">{children}</div>;
}

/** A heading over one card of rows, louder than the rows; the card's edge does the grouping. */
export function SettingsGroup({ title, description, action, children, testId }: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  testId?: string;
}): JSX.Element {
  return (
    <section className="pt-7 first:pt-0" data-testid={testId} aria-label={title}>
      <div className="flex items-end justify-between gap-4 pb-2.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] leading-snug text-fg-3">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <SettingsCard>{children}</SettingsCard>
    </section>
  );
}

/** The raised card itself; its rows get dividers inset 16px from each side. */
export function SettingsCard({ children, flush }: { children: ReactNode; flush?: boolean }): JSX.Element {
  return (
    <div className={`rounded-[10px] border border-line bg-surface ${flush ? '' : 'divide-y divide-line [&>*]:mx-4'}`}>
      {children}
    </div>
  );
}

/** A 32px tile holding a monochrome glyph, for rows that name a thing: a provider, a key, a plugin. */
export function IconTile({ children }: { children: ReactNode }): JSX.Element {
  return (
    <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-fg-2">
      {children}
    </span>
  );
}

/** Label and one line of why on the left, its control on the right; detail opens below. */
export function SettingsRow({ label, description, control, children, labelFor, testId, muted, wideControl, icon, stackOnPhone = true }: {
  label: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
  labelFor?: string;
  testId?: string;
  muted?: boolean;
  /** A field rather than a button: on a phone it takes the full width under the label. */
  wideControl?: boolean;
  icon?: ReactNode;
  /** With an icon, a phone puts the control under the text; off for a lone ⋯ button. */
  stackOnPhone?: boolean;
}): JSX.Element {
  const Label = labelFor ? 'label' : 'div';
  return (
    <div className="relative py-3" data-testid={testId}>
      <div className={`flex flex-wrap justify-between gap-x-6 gap-y-2.5 ${icon ? 'max-sm:items-start sm:items-center' : 'items-center'} ${description ? 'min-h-8' : 'min-h-5'}`}>
        <div className={`flex min-w-[9rem] flex-1 gap-3 sm:min-w-[12rem] ${icon ? 'items-start sm:items-center' : 'items-center'} ${muted ? 'opacity-50' : ''}`}>
          {icon && <IconTile>{icon}</IconTile>}
          <div className="min-w-0 flex-1">
            <Label htmlFor={labelFor} className="block text-[14px] font-medium text-fg">{label}</Label>
            {description && <div className="mt-0.5 text-[13px] leading-snug text-fg-3">{description}</div>}
          </div>
        </div>
        {control && <div className={`flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-2 ${icon && stackOnPhone ? 'max-sm:w-full max-sm:justify-start max-sm:pl-11' : ''} ${wideControl ? 'max-sm:w-full max-sm:flex-nowrap max-sm:justify-start max-sm:[&>*:not(.saved-tick)]:flex-1' : ''}`}>{control}</div>}
      </div>
      {Children.toArray(children).length > 0 && <div className={`mt-3 space-y-3 ${icon ? 'pl-11' : ''}`}>{children}</div>}
    </div>
  );
}

export interface MenuItem {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
  testId?: string;
}

/** The ⋯ button: everyday items first, destructive ones in rose under a divider. */
export function MoreMenu({ label, items, testId }: { label: string; items: MenuItem[]; testId?: string }): JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  const plain = items.filter((item) => !item.destructive);
  const danger = items.filter((item) => item.destructive);
  const render = (item: MenuItem): JSX.Element => (
    <button
      key={item.label}
      type="button"
      role="menuitem"
      disabled={item.disabled}
      data-testid={item.testId}
      onClick={() => { setOpen(false); item.onSelect(); }}
      className={`flex h-8 w-full items-center rounded-md px-2.5 text-left text-[13px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        item.destructive ? 'text-rose-300 hover:bg-rose-500/10' : 'text-fg hover:bg-white/[0.06]'
      }`}
    >
      {item.label}
    </button>
  );
  return (
    <div ref={root} className="relative">
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={testId} className={`${ICON_BTN} ${open ? 'bg-surface-2 text-fg' : ''}`}>
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute right-0 top-full z-30 mt-1 min-w-[168px] rounded-lg border border-line-2 bg-[#2f2b29] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
          {plain.map(render)}
          {plain.length > 0 && danger.length > 0 && <div className="my-1 h-px bg-line" />}
          {danger.map(render)}
        </div>
      )}
    </div>
  );
}

/** A two- or three-way choice that saves as it moves. */
export function Segmented<Value extends string | boolean>({ value, options, onChange, label, disabled }: {
  value: Value;
  options: ReadonlyArray<readonly [Value, string]>;
  onChange: (next: Value) => void;
  label: string;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 items-center gap-0.5 rounded-md border border-line-2 bg-bg/40 p-0.5">
      {options.map(([option, text]) => (
        <button
          key={String(option)}
          type="button"
          role="radio"
          aria-checked={value === option}
          disabled={disabled}
          onClick={() => { if (value !== option) onChange(option); }}
          className={`h-full rounded px-2.5 text-[12.5px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
            value === option ? 'bg-[#3a3634] text-fg' : 'text-fg-3 hover:text-fg'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** "Saved" beside a control that saved itself; holds its width so the row does not move. */
export function SavedTick({ show, testId }: { show: boolean; testId?: string }): JSX.Element {
  return (
    <span
      aria-live="polite"
      data-testid={testId}
      className={`saved-tick inline-flex w-[52px] shrink-0 items-center justify-end gap-1 text-[12.5px] text-fg-3 transition-opacity duration-300 max-sm:absolute max-sm:right-0 max-sm:top-3 ${show ? 'opacity-100' : 'opacity-0'}`}
    >
      {show && <><Check size={13} className="text-emerald-400" aria-hidden />Saved</>}
    </span>
  );
}

export type StatusTone = 'ok' | 'off' | 'warn' | 'checking';

/** One state line: an icon that says which kind, then the words. */
export function StatusLine({ tone, text, testId }: { tone: StatusTone; text: string; testId?: string }): JSX.Element {
  const icon = {
    ok: <CheckCircle2 size={13} className="shrink-0 text-emerald-400" aria-hidden />,
    off: <CircleDashed size={13} className="shrink-0 text-fg-3" aria-hidden />,
    warn: <AlertTriangle size={13} className="shrink-0 text-amber-300" aria-hidden />,
    checking: <Loader2 size={13} className="shrink-0 animate-spin text-fg-3" aria-hidden />,
  }[tone];
  return (
    <span className="flex items-start gap-1.5" data-testid={testId}>
      <span className="mt-[2px]">{icon}</span>
      <span className={tone === 'ok' ? 'text-fg-2' : tone === 'warn' ? 'text-amber-200/90' : undefined}>{text}</span>
    </span>
  );
}

/** A tinted band for an inline editor, where its row was. */
export const EDIT_BAND = 'space-y-3 rounded-lg border border-line bg-bg/40 p-4';

/** An editor card: fields above, Cancel and Save in a footer bar. */
export function FormCard({ children, footer, testId }: { children: ReactNode; footer: ReactNode; testId?: string }): JSX.Element {
  return (
    <div className="overflow-hidden rounded-lg border border-line-2 bg-bg/40" data-testid={testId}>
      <div className="space-y-3 p-4">{children}</div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2/50 px-4 py-2.5">{footer}</div>
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }): JSX.Element {
  return <p role="alert" className="text-[12.5px] text-rose-300 break-words">{children}</p>;
}

/** The OpenAI mark in the page's text colour, for ChatGPT and Codex tiles. */
export function OpenAIGlyph(): JSX.Element {
  return <img src="/chatgpt-mark.svg" alt="" className="h-[22px] w-[22px] invert opacity-75" />;
}

/**
 * The quiet row at a card's foot that opens what most people never need, as
 * the model picker's "Older models" does: a label, an optional count, a chevron.
 */
export function Disclosure({ label, cue, open, onToggle, testId, inset, children }: {
  label: string;
  /** Tints what opens, to set it apart from the rows above; for a disclosure at the card's foot. */
  inset?: boolean;
  cue?: string | null;
  open: boolean;
  onToggle: () => void;
  testId?: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div className="!mx-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        data-testid={testId}
        className="group flex h-10 w-full items-center gap-1.5 px-4 text-left text-[12.5px] text-fg-3 transition-colors hover:text-fg cursor-pointer outline-none focus-visible:text-fg"
      >
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        {cue && <span className="ml-auto text-fg-3 group-hover:text-fg-2">{cue}</span>}
      </button>
      {open && <div className={`divide-y divide-line border-t border-line [&>*]:mx-4 ${inset ? 'rounded-b-[10px] bg-bg/40' : ''}`}>{children}</div>}
    </div>
  );
}

/** The closed state of a picker: a mark, the chosen value, a chevron; styled like the composer's model button. */
export function PickerTrigger({ icon, label, detail, open, onClick, ariaLabel, testId, className = '' }: {
  icon?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  open?: boolean;
  onClick: () => void;
  ariaLabel: string;
  testId?: string;
  className?: string;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={ariaLabel}
      data-testid={testId}
      className={`inline-flex h-8 min-w-0 max-w-full items-center gap-2 rounded-md border px-2.5 text-[13px] text-fg transition-colors cursor-pointer ${
        open ? 'border-white/20 bg-white/[0.08]' : 'border-line-2 bg-surface-2 hover:border-white/20 hover:bg-[#34302e]'
      } ${className}`}
    >
      {icon && <span className="flex shrink-0 items-center text-fg-2">{icon}</span>}
      <span className="min-w-0 truncate font-medium">{label}</span>
      {detail && <span className="min-w-0 truncate text-[12.5px] text-fg-3">{detail}</span>}
      <ChevronDown size={14} aria-hidden className={`ml-auto shrink-0 text-fg-3 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

/** Closes a popover on an outside press or Escape, without letting Escape leave Settings. */
export function useDismiss(open: boolean, close: () => void): React.RefObject<HTMLDivElement | null> {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) close(); };
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open, close]);
  return root;
}
