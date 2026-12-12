/**
 * The Composer's model button and menu, for places that start a session
 * without a composer. It lists what the New screen lists, opens the same menu
 * (provider tabs, models, the model-by-effort pad), and places the menu on
 * the screen beside the button, so it is never clipped by a card or sheet.
 */

import { type JSX, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ModelMenu, resolveModelSelection, type ModelMenuConfig } from '@liggi/agent-ui-toolkit';
import { pickerSelectedModel, type LaunchModelOptions } from './launch-models';
import '../shared/anchored.css';
import { pickLaunchEffort, pickLaunchModel, pickLaunchModelAndEffort, type LaunchChoice } from './launch-choice';

/** The menu's width with the effort pad, as the Composer draws it. Mirrored in anchored.css. */
const MENU_WIDTH = 524;
const EDGE = 12;

/** The browser can hold the menu's box on the button itself (anchored.css), with nothing to measure. */
const CSS_ANCHORED = typeof CSS !== 'undefined' && CSS.supports('top', 'anchor(top)') && CSS.supports('height', 'anchor-size(height)');

export function LaunchModelPicker({ value, options, onChange, onOpenChange, label = 'Model', testId = 'launch-model' }: {
  value: LaunchChoice;
  options: LaunchModelOptions;
  onChange: (next: LaunchChoice) => void;
  /** Told when the menu opens and closes, so a surrounding layer can leave Escape and outside presses to it. */
  onOpenChange?: (open: boolean) => void;
  /** What the choice is for, read out with the model: "Model for the fix". */
  label?: string;
  testId?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const { models, defaults } = options;

  const setOpenState = useCallback((next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  }, [onOpenChange]);

  const close = useCallback((returnFocus: boolean) => {
    setOpenState(false);
    if (returnFocus) triggerRef.current?.focus();
  }, [setOpenState]);

  const config = useMemo<ModelMenuConfig>(() => ({
    availableModels: models,
    modelMenuLayout: 'rail',
    modelMenuNote: options.note,
    availableEffortsByGroup: options.effortsByGroup,
    selectedModel: pickerSelectedModel(value, defaults),
    selectedEffort: value.effort,
    onModelChange: (model, optionId) => onChange(pickLaunchModel(value, models, model, optionId, defaults)),
    onEffortChange: (effort, group) => onChange(pickLaunchEffort(value, effort, group, defaults)),
    onModelAndEffortChange: (model, effort, meta) => onChange(pickLaunchModelAndEffort(value, models, model, effort, meta.optionId, defaults)),
  }), [models, options.note, options.effortsByGroup, value, defaults, onChange]);

  const { effectiveModel, effectiveModelId, badgeEffortLabel } = resolveModelSelection(config);
  const modelLabel = effectiveModel?.label ?? effectiveModelId ?? 'Model';

  // The menu sits in a fixed box over the button, widened to the menu and
  // moved in from the screen's edges; the menu opens above or below it. The
  // browser anchors that box where it can; elsewhere it is measured here, and
  // again on every scroll and resize.
  useLayoutEffect(() => {
    if (!open || CSS_ANCHORED) { setPlace(null); return; }
    const measure = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(MENU_WIDTH, window.innerWidth - EDGE * 2);
      const left = Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE));
      setPlace({ left, top: rect.top, width, height: rect.height });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open]);

  // Escape closes the menu first, before anything around it hears the key.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  useEffect(() => () => { if (open) onOpenChange?.(false); }, [open, onOpenChange]);

  return (
    <div ref={anchorRef} className="launch-model-picker relative flex min-w-0" data-testid={testId}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpenState(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${modelLabel}${badgeEffortLabel ? `, ${badgeEffortLabel}` : ''}. Change`}
        data-testid={`${testId}-trigger`}
        data-provider={value.endpointModel ? 'endpoint' : value.provider}
        className={`flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs text-composer-text-secondary transition-colors cursor-pointer hover:bg-composer-surface-elevated hover:text-composer-text ${open ? 'bg-composer-surface-elevated text-composer-text' : ''}`}
      >
        {effectiveModel?.icon && <span className="flex size-3.5 shrink-0 items-center justify-center" aria-hidden>{effectiveModel.icon}</span>}
        <span className="min-w-0 text-left">
          {modelLabel}
          {badgeEffortLabel && <span className="ml-1.5 text-composer-text-faint">{badgeEffortLabel}</span>}
        </span>
        {open ? <ChevronUp size={12} className="shrink-0" /> : <ChevronDown size={12} className="shrink-0" />}
      </button>
      {open && (CSS_ANCHORED || place) && (
        <div className="launch-model-picker__box fixed z-[60]" style={place ?? undefined}>
          <ModelMenu
            config={config}
            anchorRef={anchorRef}
            onClose={close}
            fitToViewport
            className="left-0 right-auto w-full max-sm:w-full"
          />
        </div>
      )}
    </div>
  );
}
