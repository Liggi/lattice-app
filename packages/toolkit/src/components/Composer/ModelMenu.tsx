import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, type RefObject } from 'react';
import { ChevronUp, ChevronDown, Check } from 'lucide-react';
import { cn } from '../../utils/cn.js';
import { ModelEffortPad, estimateMatrixHeight } from './ModelEffortPad.js';
import type { ComposerRuntimeConfig } from './types.js';

/** The model and effort settings a model menu reads: the same fields the Composer takes. */
export type ModelMenuConfig = Pick<ComposerRuntimeConfig,
  | 'availableModels' | 'modelMenuLayout' | 'effortGroup' | 'modelMenuNote' | 'selectedModel' | 'sessionModel'
  | 'onModelChange' | 'availableEfforts' | 'availableEffortsByGroup' | 'selectedEffort' | 'onEffortChange' | 'onModelAndEffortChange'>;

export type ModelMenuModel = NonNullable<ComposerRuntimeConfig['availableModels']>[number];

/** What a model menu's settings come to: the model and effort in force, and the label a trigger shows. */
export function resolveModelSelection(config: ModelMenuConfig | undefined) {
  const availableModels = config?.availableModels ?? [];
  const selectedModel = config?.selectedModel ?? null;
  const sessionModel = config?.sessionModel ?? null;
  const isModelSelectorEnabled = availableModels.length > 0 && !!config?.onModelChange;
  const defaultModel = availableModels.find((m) => m.isDefault);
  // A creation default cannot identify an existing session. Keep an unlisted
  // model's id too: a stale catalog must never relabel it as another model.
  const effectiveModelId = selectedModel ?? sessionModel ?? defaultModel?.id;
  const effectiveModel = availableModels.find((m) => m.id === effectiveModelId);
  const availableEfforts = config?.availableEfforts ?? [];
  const availableEffortsByGroup = config?.availableEffortsByGroup;
  const selectedEffort = config?.selectedEffort ?? null;
  const modelGroups = Array.from(new Set(availableModels.map((m) => m.group ?? '')));
  const effectiveGroup = effectiveModel?.group ?? (modelGroups.length === 1 ? modelGroups[0] : '');
  const activeEfforts = availableEfforts.length > 0
    ? availableEfforts
    : (availableEffortsByGroup?.[effectiveGroup] ?? []);
  const isEffortSelectorEnabled = activeEfforts.length > 0 && isModelSelectorEnabled;
  const defaultEffort =
    (effectiveModel?.defaultEffort
      ? activeEfforts.find((e) => e.id === effectiveModel.defaultEffort)
      : undefined)
    ?? activeEfforts.find((e) => e.isDefault);
  const effectiveEffort = selectedEffort
    ? activeEfforts.find((e) => e.id === selectedEffort)
    : defaultEffort;
  // Show the effort label on the badge only when a non-default effort is active.
  const isEffectiveEffortDefault =
    !effectiveEffort
    || (effectiveModel?.defaultEffort
      ? effectiveEffort.id === effectiveModel.defaultEffort
      : effectiveEffort.isDefault === true);
  const badgeEffortLabel =
    isEffortSelectorEnabled && effectiveEffort && !isEffectiveEffortDefault
      ? effectiveEffort.label
      : null;
  return {
    isModelSelectorEnabled,
    effectiveModelId,
    effectiveModel,
    modelGroups,
    effectiveGroup,
    activeEfforts,
    isEffortSelectorEnabled,
    effectiveEffort,
    badgeEffortLabel,
  };
}

/**
 * The Composer's model menu on its own: provider tabs, models, and the
 * model-by-effort pad. It sits absolutely in its nearest positioned ancestor,
 * above or below as there is room, and closes on a press outside it and
 * `anchorRef` (the button that opened it).
 */
export function ModelMenu({ config, anchorRef, onClose, className, fitToViewport = false }: {
  config: ModelMenuConfig;
  anchorRef: RefObject<HTMLElement | null>;
  /** `returnFocus` is true when the menu closed from the keyboard or a pick, so focus goes back to the button. */
  onClose: (returnFocus: boolean) => void;
  className?: string;
  /** Measure room against the window alone, not scrolling ancestors: for a menu placed with fixed positioning. */
  fitToViewport?: boolean;
}): React.JSX.Element {
  const availableModels = config.availableModels ?? [];
  const modelMenuNote = config.modelMenuNote;
  const modelMenuLayout = config.modelMenuLayout ?? 'rows';
  const onModelChange = config.onModelChange;
  const availableEfforts = config.availableEfforts ?? [];
  const availableEffortsByGroup = config.availableEffortsByGroup;
  const onEffortChange = config.onEffortChange;
  const onModelAndEffortChange = config.onModelAndEffortChange;
  const {
    isModelSelectorEnabled,
    effectiveModel,
    modelGroups,
    effectiveGroup,
    activeEfforts,
    isEffortSelectorEnabled,
    effectiveEffort,
  } = resolveModelSelection(config);

  const modelMenuListRef = useRef<HTMLDivElement>(null);
  const [modelMenuFocusIndex, setModelMenuFocusIndex] = useState(-1);
  const [showOtherModels, setShowOtherModels] = useState(false);

  const matrixCloseTimerRef = useRef<number | null>(null);
  const cancelMatrixClose = useCallback(() => {
    if (matrixCloseTimerRef.current !== null) {
      window.clearTimeout(matrixCloseTimerRef.current);
      matrixCloseTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => cancelMatrixClose(), [cancelMatrixClose]);

  const closeModelMenu = useCallback((returnFocus: boolean) => {
    cancelMatrixClose();
    onClose(returnFocus);
  }, [cancelMatrixClose, onClose]);

  useEffect(() => {
    const handlePointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target) || modelMenuListRef.current?.contains(target)) return;
      closeModelMenu(false);
    };
    document.addEventListener('pointerdown', handlePointer);
    return () => document.removeEventListener('pointerdown', handlePointer);
  }, [anchorRef, closeModelMenu]);

  // Flat list of every selectable row across both sections, so roving focus and
  // keyboard nav span "Model" + "Reasoning" as one list. Effort rows are only
  // present when the effort props are provided.
  // Models marked `other` sit behind one "Other models" row, opened in place.
  // The rail layout shows one group at a time, picked from a column of marks.
  const isRail = modelMenuLayout === 'rail';
  const [viewGroup, setViewGroup] = useState('');
  const modelsInView = isRail ? availableModels.filter((m) => (m.group ?? '') === viewGroup) : availableModels;
  const isViewingActiveGroup = !isRail || modelGroups.length <= 1 || effectiveGroup === viewGroup;
  const effortsForGroup = (group: string) =>
    availableEffortsByGroup?.[group] ?? (group === effectiveGroup ? activeEfforts : []);
  const groupUsesMatrix = (group: string) => {
    const groupEfforts = effortsForGroup(group);
    if (groupEfforts.length < 2) return false;
    return availableModels.some((m) => (m.group ?? '') === group && Array.isArray(m.efforts) && m.efforts.length > 0);
  };
  const isViewingMatrix = isRail && groupUsesMatrix(viewGroup);
  const viewedEfforts = !isRail ? activeEfforts : effortsForGroup(viewGroup);
  const effortsInView = isModelSelectorEnabled && viewedEfforts.length > 0 && (!isRail || isViewingActiveGroup || Boolean(availableEffortsByGroup?.[viewGroup]?.length));
  const commonModels = modelsInView.filter((m) => !m.other);
  const otherModels = modelsInView.filter((m) => m.other);
  const modelRowsFor = (otherShown: boolean) => [
    ...commonModels.map((m) => ({ kind: 'model' as const, id: m.id, isDefault: m.isDefault })),
    ...(otherModels.length > 0 ? [{ kind: 'other-models' as const, id: 'other-models' }] : []),
    ...(otherShown ? otherModels.map((m) => ({ kind: 'model' as const, id: m.id, isDefault: m.isDefault })) : []),
  ];
  const menuRows: Array<
    | { kind: 'model'; id: string; isDefault?: boolean }
    | { kind: 'other-models'; id: string; isDefault?: boolean }
    | { kind: 'effort'; id: string; isDefault?: boolean }
  > = [
    ...modelRowsFor(showOtherModels),
    ...(effortsInView
      ? viewedEfforts.map((eff) => ({ kind: 'effort' as const, id: eff.id, isDefault: eff.isDefault }))
      : []),
  ];

  // Activate a row: choosing a model closes the menu (returning focus to the
  // trigger); choosing an effort keeps the menu open (users often set both).
  const activateMenuRow = useCallback(
    (row: { kind: 'model' | 'other-models' | 'effort'; id: string; isDefault?: boolean }) => {
      if (row.kind === 'other-models') {
        setShowOtherModels((shown) => !shown);
      } else if (row.kind === 'model') {
        onModelChange?.(row.isDefault ? null : row.id, row.id);
        closeModelMenu(true);
      } else {
        onEffortChange?.(row.isDefault ? null : row.id, isRail ? viewGroup : undefined);
      }
    },
    [onModelChange, onEffortChange, closeModelMenu, isRail, viewGroup],
  );

  // Open the menu focused on the effective model's row, with Other models
  // open when that is where it is.
  useEffect(() => {
    const inOther = effectiveModel?.other === true;
    setShowOtherModels(inOther);
    setViewGroup(effectiveModel?.group ?? modelGroups[0] ?? '');
    const idx = modelRowsFor(inOther).findIndex((row) => row.kind === 'model' && row.id === (effectiveModel?.id ?? null));
    setModelMenuFocusIndex(idx >= 0 ? idx : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on opening or a new effective model only, so a re-render cannot close Other models
  }, [effectiveModel?.id]);

  // In the rail layout, focus follows the group being viewed.
  useEffect(() => {
    if (!isRail) return;
    const idx = modelRowsFor(showOtherModels).findIndex((row) => row.kind === 'model' && row.id === (effectiveModel?.id ?? null));
    setModelMenuFocusIndex(idx >= 0 ? idx : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the viewed group changes
  }, [viewGroup]);

  // Fit the open menu inside the area that can show it. Any scrolling or
  // overflow-hidden ancestor clips the menu, so it opens upward only when it
  // fits there or has more room there than below, and is capped to the room.
  const [modelMenuFit, setModelMenuFit] = useState<{ below: boolean; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const menu = modelMenuListRef.current;
      const anchor = menu?.offsetParent;
      if (!menu || !anchor) return;
      let top = 0;
      let bottom = window.innerHeight;
      for (let el = fitToViewport ? null : anchor.parentElement; el; el = el.parentElement) {
        const { overflowY } = getComputedStyle(el);
        if (overflowY === 'visible') continue;
        const r = el.getBoundingClientRect();
        top = Math.max(top, r.top);
        bottom = Math.min(bottom, r.bottom);
      }
      const r = anchor.getBoundingClientRect();
      const gap = 16;
      const above = r.top - top - gap;
      const belowRoom = bottom - r.bottom - gap;
      const natural = Number(menu.dataset.naturalHeight) || menu.scrollHeight + 2;
      const below = natural > above && belowRoom > above;
      const maxHeight = Math.max(0, Math.min(window.innerHeight * 0.6, below ? belowRoom : above));
      setModelMenuFit((prev) => (prev && prev.below === below && prev.maxHeight === maxHeight ? prev : { below, maxHeight }));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [viewGroup, showOtherModels, fitToViewport]);

  // Move DOM focus onto the active row as it changes (skipped when the 2D matrix owns focus).
  useEffect(() => {
    if (isViewingMatrix || modelMenuFocusIndex < 0 || !modelMenuListRef.current) return;
    const items = modelMenuListRef.current.querySelectorAll<HTMLElement>('[data-menu-option]');
    items[modelMenuFocusIndex]?.focus();
  }, [isViewingMatrix, modelMenuFocusIndex]);

  const handleModelMenuKeyDown = (e: React.KeyboardEvent) => {
    const count = menuRows.length;
    if (count === 0) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setModelMenuFocusIndex((i) => (i < 0 ? 0 : (i + 1) % count));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setModelMenuFocusIndex((i) => (i <= 0 ? count - 1 : i - 1));
        break;
      case 'Home':
        e.preventDefault();
        setModelMenuFocusIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setModelMenuFocusIndex(count - 1);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (modelMenuFocusIndex >= 0) activateMenuRow(menuRows[modelMenuFocusIndex]);
        break;
      case 'Escape':
        e.preventDefault();
        closeModelMenu(true);
        break;
    }
  };

    // Semantic class hooks for product skinning (the toolkit's established
    // inversion pattern — consumers restyle these via CSS, not by forking):
    //   composer-model-menu              — the popover panel
    //   composer-model-menu-section      — a section header ("Model"/"Reasoning")
    //   composer-model-menu-item         — a selectable row
    //   composer-model-menu-item-label   — the row's primary label
    //   composer-model-menu-item-description — the row's secondary description
    //   composer-model-badge             — the interactive trigger badge (above)
    const renderRow = (
      row: { id: string; label: string; description?: string; isDefault?: boolean },
      kind: 'model' | 'effort',
      flatIndex: number,
      isChecked: boolean,
    ) => (
      <button
        key={row.id}
        type="button"
        role="menuitemradio"
        aria-checked={isChecked}
        data-menu-option
        tabIndex={flatIndex === modelMenuFocusIndex ? 0 : -1}
        onClick={() => activateMenuRow({ kind, id: row.id, isDefault: row.isDefault })}
        className={cn(
          'composer-model-menu-item flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer outline-none',
          'hover:bg-composer-surface-elevated focus-visible:bg-composer-surface-elevated',
        )}
        data-testid={`${kind}-option-${row.id}`}
      >
        <span className="mt-0.5 w-3.5 shrink-0">
          {isChecked && <Check size={14} className="text-composer-text" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn('composer-model-menu-item-label text-sm truncate', isChecked ? 'text-composer-text' : 'text-composer-text-secondary')}>
              {row.label}
            </span>
            {row.isDefault && !/\bdefault\b/i.test(row.label) && (
              <span className="text-[11px] text-composer-text-faint whitespace-nowrap">
                default
              </span>
            )}
          </span>
          {row.description && (
            <span className="composer-model-menu-item-description block text-xs leading-snug text-composer-text-faint mt-0.5">
              {row.description}
            </span>
          )}
        </span>
      </button>
    );

    const rowIndex = (kind: 'model' | 'other-models' | 'effort', id: string) =>
      menuRows.findIndex((row) => row.kind === kind && row.id === id);

    const sectionHeader = (label: string) => (
      <div className="composer-model-menu-section px-2 pt-2 pb-1 text-xs font-medium text-composer-text-faint">
        {label}
      </div>
    );

    if (isRail) {
      const railRow = (
        row: { id: string; label: string; isDefault?: boolean; detail?: string; other?: boolean },
        kind: 'model' | 'effort',
        isChecked: boolean,
      ) => (
        <button
          key={row.id}
          type="button"
          role="menuitemradio"
          aria-checked={isChecked}
          data-menu-option
          tabIndex={rowIndex(kind, row.id) === modelMenuFocusIndex ? 0 : -1}
          onClick={() => activateMenuRow({ kind, id: row.id, isDefault: row.isDefault })}
          className="composer-model-menu-item flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer outline-none hover:bg-composer-surface-elevated focus-visible:bg-composer-surface-elevated"
          data-testid={`${kind}-option-${row.id}`}
        >
          <span className="min-w-0 flex-1">
            <span className={cn('composer-model-menu-item-label block text-sm', isChecked ? 'text-composer-text' : row.other ? 'text-composer-text-faint' : 'text-composer-text-secondary')}>
              {row.label}
            </span>
            {row.detail && <span className="block truncate text-[11px] leading-snug text-composer-text-faint">{row.detail}</span>}
          </span>
          <span className="w-3.5 shrink-0">
            {isChecked && <Check size={14} className="text-composer-text" />}
          </span>
        </button>
      );
      // One height for every non-matrix group; matrix popovers size naturally
      // to their content with a sleek top provider bar so short providers
      // never sit inside awkward empty vertical voids.
      const anyMatrixGroup = modelGroups.some((g) => groupUsesMatrix(g));
      const markColumn = modelGroups.length > 1 ? 6 + modelGroups.length * 40 : 0;
      const railHeight = Math.max(markColumn, ...modelGroups.map((group) => {
        const inGroup = availableModels.filter((m) => (m.group ?? '') === group);
        if (groupUsesMatrix(group)) {
          const visibleCount = inGroup.filter((m) => !m.other).length
            + (group === viewGroup && showOtherModels ? inGroup.filter((m) => m.other).length : 0);
          return estimateMatrixHeight(
            visibleCount,
            inGroup.some((m) => m.other),
            Boolean(modelMenuNote && group === modelGroups[0]),
          );
        }
        const rows = inGroup.filter((m) => !m.other).reduce((sum, m) => sum + (m.detail ? 47 : 32), 0);
        const older = inGroup.some((m) => m.other) ? 28 : 0;
        const groupHasEfforts = (availableEffortsByGroup?.[group]?.length ?? 0) > 0
          || (isEffortSelectorEnabled && effectiveGroup === group)
          || config.effortGroup === group;
        const efforts = groupHasEfforts ? 59 : 0;
        // Padding and border, the group's header, then its rows as drawn.
        return 14 + (group ? 26 : 0) + rows + older + efforts;
      }));
      const groupIcon = (group: string) => availableModels.find((m) => (m.group ?? '') === group)?.icon;
      const shortProviderLabel = (group: string) =>
        group === 'Your endpoints' ? 'Endpoints' : group;
      return (
        <>
          {anyMatrixGroup && (
            <div
              aria-hidden
              onClick={() => closeModelMenu(false)}
              className="fixed inset-0 z-40 bg-black/50 sm:hidden"
            />
          )}
          <div
            ref={modelMenuListRef}
            role="menu"
            data-testid="model-menu"
            onKeyDown={isViewingMatrix ? undefined : handleModelMenuKeyDown}
            data-natural-height={railHeight}
            style={{
              height: anyMatrixGroup ? undefined : railHeight,
              maxHeight: modelMenuFit?.maxHeight,
            }}
            className={cn(
              'composer-model-menu absolute right-0 z-50 flex max-h-[75dvh]',
              anyMatrixGroup
                ? 'flex-col w-[524px] rounded-[14px] border border-white/[0.11] bg-[var(--color-menu-deep,#191715)] shadow-[0_24px_64px_rgba(0,0,0,0.68),0_0_0_1px_rgba(255,255,255,0.03)]'
                : 'w-[380px] rounded-[10px] border border-white/[0.11] bg-composer-surface shadow-[0_18px_48px_rgba(0,0,0,0.62)]',
              modelMenuFit?.below ? 'top-full mt-2' : 'bottom-full mb-2',
              'overflow-hidden max-sm:left-0 max-sm:w-auto',
              className,
            )}
          >
            {modelGroups.length > 1 && (
              <div
                className={cn(
                  'flex shrink-0 gap-1 border-white/[0.07]',
                  anyMatrixGroup
                    ? 'flex-row border-b px-2 sm:px-2.5 py-2'
                    : 'w-11 flex-col border-r p-1',
                )}
                role="tablist"
                aria-label="Providers"
              >
                {modelGroups.map((group) => {
                  const viewing = group === viewGroup;
                  const isGroupActive = group === effectiveGroup;
                  return (
                    <button
                      key={group}
                      type="button"
                      role="tab"
                      aria-selected={viewing}
                      aria-label={isGroupActive ? `${group} (active)` : group}
                      title={isGroupActive ? `${group} (active)` : group}
                      onClick={() => { cancelMatrixClose(); setViewGroup(group); setShowOtherModels(group === effectiveGroup && effectiveModel?.other === true); }}
                      className={cn(
                        'relative flex items-center justify-center transition-colors cursor-pointer outline-none',
                        anyMatrixGroup
                          ? 'flex-1 flex-col sm:flex-row gap-0.5 sm:gap-1.5 rounded-lg py-1.5 sm:py-0 sm:h-8 px-1.5 sm:px-2 text-[10px] sm:text-[12px] font-medium [&_svg]:size-3.5'
                          : 'aspect-square w-full rounded-md [&_svg]:size-4',
                        viewing
                          ? 'bg-white/[0.10] text-composer-text ring-1 ring-inset ring-white/[0.08]'
                          : isGroupActive
                            ? 'text-composer-text/85 hover:bg-white/[0.05] hover:text-composer-text focus-visible:bg-white/[0.06]'
                            : 'text-composer-text-faint hover:bg-white/[0.05] hover:text-composer-text-secondary focus-visible:bg-white/[0.06]',
                      )}
                      data-testid={`model-group-${group}`}
                      data-active-provider={isGroupActive ? 'true' : undefined}
                    >
                      {groupIcon(group)}
                      {anyMatrixGroup && (
                        <span className="truncate leading-none">{shortProviderLabel(group)}</span>
                      )}
                      {anyMatrixGroup && isGroupActive && (
                        <Check
                          size={11}
                          aria-hidden
                          className={cn(
                            'hidden sm:inline shrink-0',
                            viewing ? 'text-composer-text/75' : 'text-composer-text/70',
                          )}
                        />
                      )}
                      {anyMatrixGroup && isGroupActive && !viewing && (
                        <span
                          aria-hidden
                          className="sm:hidden absolute bottom-0.5 inset-x-4 h-[1.5px] rounded-full bg-composer-text/55"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            <div className={cn('min-w-0 flex-1 overflow-y-auto overscroll-contain', isViewingMatrix ? 'flex flex-col' : 'p-2')}>
              {isViewingMatrix ? (
                <ModelEffortPad
                  groupLabel={viewGroup || undefined}
                  commonModels={commonModels}
                  otherModels={otherModels}
                  showOtherModels={showOtherModels}
                  onToggleOtherModels={() => setShowOtherModels((shown) => !shown)}
                  efforts={viewedEfforts}
                  committedModelId={effectiveModel?.id ?? null}
                  committedEffortId={effectiveEffort?.id ?? null}
                  isActiveGroup={isViewingActiveGroup}
                  note={modelMenuNote && viewGroup === modelGroups[0] ? modelMenuNote : undefined}
                  onCommit={(model, effort) => {
                    const nextModelId = model.isDefault ? null : model.id;
                    const isModelDefaultEffort = model.defaultEffort
                      ? effort.id === model.defaultEffort
                      : effort.isDefault === true;
                    const nextEffortId = isModelDefaultEffort ? null : effort.id;
                    if (onModelAndEffortChange) {
                      onModelAndEffortChange(nextModelId, nextEffortId, { optionId: model.id, group: viewGroup || undefined });
                    } else {
                      onModelChange?.(nextModelId, model.id);
                      onEffortChange?.(nextEffortId, viewGroup || undefined);
                    }
                    cancelMatrixClose();
                    matrixCloseTimerRef.current = window.setTimeout(() => {
                      matrixCloseTimerRef.current = null;
                      closeModelMenu(true);
                    }, 150);
                  }}
                  onClose={() => closeModelMenu(true)}
                />
              ) : (
                <>
                  {viewGroup && (
                    <div className="composer-model-menu-section px-2 pt-1.5 pb-1 text-xs font-medium text-composer-text-faint">{viewGroup}</div>
                  )}
                  {commonModels.map((model) => railRow(model, 'model', model.id === (effectiveModel?.id ?? null)))}
                  {otherModels.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      aria-expanded={showOtherModels}
                      data-menu-option
                      tabIndex={rowIndex('other-models', 'other-models') === modelMenuFocusIndex ? 0 : -1}
                      onClick={() => activateMenuRow({ kind: 'other-models', id: 'other-models' })}
                      className="composer-model-menu-item flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer outline-none hover:bg-composer-surface-elevated focus-visible:bg-composer-surface-elevated"
                      data-testid="model-menu-other"
                    >
                      <span className="flex-1 text-xs text-composer-text-faint">Older models</span>
                      <span className="flex w-3.5 shrink-0 justify-center">
                        {showOtherModels
                          ? <ChevronUp size={14} aria-hidden className="text-composer-text-faint" />
                          : <ChevronDown size={14} aria-hidden className="text-composer-text-faint" />}
                      </span>
                    </button>
                  )}
                  {showOtherModels && otherModels.map((model) => railRow(model, 'model', model.id === (effectiveModel?.id ?? null)))}
                  {effortsInView && (
                    <>
                      <div className="mx-2 mt-1 border-t border-composer-border" />
                      <div className="composer-model-menu-section px-2 pt-2.5 pb-1 text-xs font-medium text-composer-text-faint">Reasoning</div>
                      <div className="flex flex-wrap gap-0.5 pb-1 pl-0.5">
                        {viewedEfforts.map((eff) => {
                          const isChecked = isViewingActiveGroup
                            ? eff.id === (effectiveEffort?.id ?? null)
                            : eff.isDefault === true;
                          return (
                            <button
                              key={eff.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isChecked}
                              data-menu-option
                              tabIndex={rowIndex('effort', eff.id) === modelMenuFocusIndex ? 0 : -1}
                              onClick={() => activateMenuRow({ kind: 'effort', id: eff.id, isDefault: eff.isDefault })}
                              title={eff.isDefault ? `${eff.label} (default)` : eff.label}
                              className={cn(
                                'rounded-md px-1.5 py-1 text-xs transition-colors cursor-pointer outline-none',
                                isChecked ? 'bg-composer-surface-elevated text-composer-text' : 'text-composer-text-secondary hover:bg-composer-surface-elevated hover:text-composer-text focus-visible:bg-composer-surface-elevated',
                              )}
                              data-testid={`effort-option-${eff.id}`}
                            >
                              {eff.label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                  {modelMenuNote && viewGroup === modelGroups[0] && (
                    <p className="composer-model-menu-note px-2 pt-2 pb-1 text-xs leading-snug text-composer-text-faint" data-testid="model-menu-note">
                      {modelMenuNote}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      );
    }

    return (
      <div
        ref={modelMenuListRef}
        role="menu"
        data-testid="model-menu"
        onKeyDown={handleModelMenuKeyDown}
        style={{ maxHeight: modelMenuFit?.maxHeight }}
        className={cn('composer-model-menu absolute right-0 z-50 min-w-[200px]', modelMenuFit?.below ? 'top-full mt-2' : 'bottom-full mb-2', 'max-w-[min(300px,calc(100vw-2rem))] max-h-[60dvh] overflow-y-auto overscroll-contain rounded-[10px] border border-composer-border bg-composer-surface p-1', className)}
      >
        {isEffortSelectorEnabled && sectionHeader('Model')}
        {commonModels.map((model) =>
          renderRow(model, 'model', rowIndex('model', model.id), model.id === (effectiveModel?.id ?? null)),
        )}
        {otherModels.length > 0 && (
          <button
            type="button"
            role="menuitem"
            aria-expanded={showOtherModels}
            data-menu-option
            tabIndex={rowIndex('other-models', 'other-models') === modelMenuFocusIndex ? 0 : -1}
            onClick={() => activateMenuRow({ kind: 'other-models', id: 'other-models' })}
            className={cn(
              'composer-model-menu-item flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer outline-none',
              'hover:bg-composer-surface-elevated focus-visible:bg-composer-surface-elevated',
            )}
            data-testid="model-menu-other"
          >
            <span className="w-3.5 shrink-0" />
            <span className="composer-model-menu-item-label flex-1 text-sm text-composer-text-secondary">Other models</span>
            {showOtherModels
              ? <ChevronUp size={14} aria-hidden className="shrink-0 text-composer-text-faint" />
              : <ChevronDown size={14} aria-hidden className="shrink-0 text-composer-text-faint" />}
          </button>
        )}
        {showOtherModels && otherModels.map((model) =>
          renderRow(model, 'model', rowIndex('model', model.id), model.id === (effectiveModel?.id ?? null)),
        )}
        {modelMenuNote && !isEffortSelectorEnabled && (
          <p className="composer-model-menu-note pl-[30px] pr-2 pt-2 pb-1 text-xs leading-snug text-composer-text-faint" data-testid="model-menu-note">
            {modelMenuNote}
          </p>
        )}
        {isEffortSelectorEnabled && (
          <>
            {sectionHeader('Reasoning')}
            {availableEfforts.map((eff) =>
              renderRow(eff, 'effort', rowIndex('effort', eff.id), eff.id === (effectiveEffort?.id ?? null)),
            )}
          </>
        )}
        {modelMenuNote && isEffortSelectorEnabled && (
          <p className="composer-model-menu-note pl-[30px] pr-2 pt-2 pb-1 text-xs leading-snug text-composer-text-faint" data-testid="model-menu-note">
            {modelMenuNote}
          </p>
        )}
      </div>
    );
}
