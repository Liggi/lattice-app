/**
 * The models a new session can start on, as the New screen's picker lists
 * them, and the create-call fields a pick comes to. Anywhere else that starts
 * a session (an annotation's fix) uses these so it offers the same choices and
 * sends the same request.
 */

import React from 'react';
import type { ComposerRuntimeConfig } from '@liggi/agent-ui-toolkit';
import { ANTIGRAVITY_EFFORT_LABELS, ANTIGRAVITY_MODELS, DEFAULT_ANTIGRAVITY_PICKER_ID, antigravityModelEntry, antigravityModelId } from '@/constants/antigravity-models.js';
import { coordinatorClaudeModelFrom, coordinatorCodexDefaultsFrom } from '@/constants/coordinator-defaults';
import { DEFAULT_INKLING_MODEL_ID, INKLING_MODELS } from '@/constants/inkling-models.js';
import { DEFAULT_OPENCODE_MODEL_ID } from '@/constants/opencode-models.js';
import { CLAUDE_EFFORTS, DEFAULT_CLAUDE_EFFORT, effortsForClaudeModel, formatClaudeModelLabel } from '@/constants/claude-models';
import { endpointModelOption, type ClaudeEndpoint } from '@/constants/claude-endpoint';
import { codexEffortColumns, codexDefaultEffortForModel, type CodexLevels, CODEX_MODELS, DEFAULT_CODEX_EFFORT, DEFAULT_CODEX_MODEL_ID, effortsForCodexModel, formatCodexModelLabel } from '@/constants/codex-models';
import type { Provider } from '@/types/unified-messages';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { useClaudeModels } from '../../hooks/useClaudeModels';
import { useInklingStatus } from '../../hooks/useInklingStatus';
import { ModelMark } from './ModelMark';

/**
 * Stands for "no --model" in the picker. Choosing the default row sends no
 * model, so this id never reaches the server.
 */
export const CLAUDE_CLI_DEFAULT_MODEL = 'claude-cli-default';

/** The picker group that holds saved endpoints. */
export const ENDPOINT_GROUP = 'Your endpoints';

type PickerModel = NonNullable<ComposerRuntimeConfig['availableModels']>[number];

/** Each provider's starting model and effort, from Settings (or a project's coordinator settings). */
export interface LaunchDefaults {
  claudeModel: string;
  /** `server.defaultClaudeEffort` for standalone sessions; unset leaves the effort to the Claude CLI. */
  claudeEffort?: string;
  codexModel: string;
  codexEffort: string;
  codexLevels?: CodexLevels;
  /** Whether `codexEffort` came from `server.defaultCodexEffort` and should be sent on standalone Codex creation. */
  codexEffortConfigured?: boolean;
  antigravityModel: string;
}

export interface LaunchModelOptions {
  models: PickerModel[];
  effortsByGroup: NonNullable<ComposerRuntimeConfig['availableEffortsByGroup']>;
  note: string | undefined;
  defaults: LaunchDefaults;
  endpoints: ClaudeEndpoint[];
}

/** The provider Settings names for new sessions; an endpoint is a Claude session on that server's model. */
export function settingsDefaultProvider(value: string | undefined, inklingInstalled: boolean): Provider {
  if (value === 'codex' || value === 'antigravity') return value;
  if (value === 'inkling' && inklingInstalled) return 'inkling';
  return 'claude';
}

/** The provider a picker group starts. */
export function providerForGroup(group: string | undefined): Provider {
  return group === 'OpenAI' ? 'codex'
    : group === 'Google' ? 'antigravity'
    : group === 'Local' ? 'inkling'
    : 'claude';
}

/** Configured standalone Codex effort (`server.defaultCodexEffort`), or undefined when unset or unknown. */
export function standaloneCodexEffortFrom(server: { defaultCodexEffort?: string; codexLevels?: CodexLevels } | null | undefined): string | undefined {
  const value = server?.defaultCodexEffort?.trim();
  return value && codexEffortColumns(server?.codexLevels).some((effort) => effort.id === value) ? value : undefined;
}

/** Configured standalone Claude effort (`server.defaultClaudeEffort`), or undefined when unset or unknown. */
export function standaloneClaudeEffortFrom(server: { defaultClaudeEffort?: string } | null | undefined): string | undefined {
  const value = server?.defaultClaudeEffort?.trim();
  return value && CLAUDE_EFFORTS.some((effort) => effort.id === value) ? value : undefined;
}

/** The configured effort where the model takes it, else the Claude CLI's own default. */
function claudeDefaultEffortForModel(model: string, configured: string | undefined): string {
  return configured && effortsForClaudeModel(model).includes(configured) ? configured : DEFAULT_CLAUDE_EFFORT;
}

/**
 * One picker for every model a new session can start on: Claude, OpenAI,
 * Google, Inkling when installed, and the saved endpoints, each under its own
 * mark. A new project offers the same list, with its configured coordinator
 * models as defaults.
 */
export function useLaunchModelOptions({ coordinator = false }: { coordinator?: boolean } = {}): LaunchModelOptions {
  const { serverConfig, coordinatorConfig, claudeEndpoints } = usePreferencesContext();
  const { data: inkling } = useInklingStatus();
  const claudeModels = useClaudeModels();
  const coordinatorSettings = { coordinator: coordinatorConfig ?? undefined, server: serverConfig ?? undefined };

  // A Claude session with no configured model runs on the Claude CLI's own
  // default, which only the CLI knows, so it is shown as that.
  const claudeDefaultModel = coordinator
    ? coordinatorClaudeModelFrom(coordinatorSettings) ?? CLAUDE_CLI_DEFAULT_MODEL
    : serverConfig?.defaultModel?.trim() || CLAUDE_CLI_DEFAULT_MODEL;
  const claudeDefaultEffort = coordinator ? undefined : standaloneClaudeEffortFrom(serverConfig);
  const coordinatorCodexDefaults = coordinatorCodexDefaultsFrom(coordinatorSettings);
  const codexDefaultModel = coordinator ? coordinatorCodexDefaults.model : serverConfig?.defaultCodexModel?.trim() || DEFAULT_CODEX_MODEL_ID;
  const antigravityDefaultModel = antigravityModelEntry(serverConfig?.defaultAntigravityModel)?.id ?? DEFAULT_ANTIGRAVITY_PICKER_ID;
  const levels = serverConfig?.codexLevels;
  const configuredStandaloneCodexEffort = standaloneCodexEffortFrom(serverConfig);
  const codexDefaultEffort = coordinator
    ? coordinatorCodexDefaults.reasoningEffort
    : configuredStandaloneCodexEffort ?? DEFAULT_CODEX_EFFORT;

  const claudeAvailableModels = React.useMemo(() => {
    const claudeMark = <ModelMark kind="claude" />;
    const selectable: PickerModel[] = claudeModels.models.map((m) => ({
      id: m.id,
      label: m.label,
      description: m.description,
      isDefault: m.id === claudeDefaultModel,
      other: m.other,
      icon: claudeMark,
      group: 'Claude',
      efforts: effortsForClaudeModel(m.id),
      defaultEffort: claudeDefaultEffortForModel(m.id, claudeDefaultEffort),
    }));
    if (!selectable.some((m) => m.id === claudeDefaultModel)) {
      const cliDefaultLabel = claudeModels.cliDefaultModel
        ? claudeModels.models.find((m) => m.id === claudeModels.cliDefaultModel)?.label ?? claudeModels.cliDefaultModel
        : null;
      selectable.unshift({
        id: claudeDefaultModel,
        label: claudeDefaultModel === CLAUDE_CLI_DEFAULT_MODEL
          ? 'Claude Code default'
          : formatClaudeModelLabel(claudeDefaultModel),
        ...(claudeDefaultModel === CLAUDE_CLI_DEFAULT_MODEL
          ? { description: cliDefaultLabel
            ? `Runs ${cliDefaultLabel} for your account`
            : "Runs your Claude CLI's default" }
          : {}),
        isDefault: true,
        icon: claudeMark,
        group: 'Claude',
        efforts: effortsForClaudeModel(claudeDefaultModel),
        defaultEffort: claudeDefaultEffortForModel(claudeDefaultModel, claudeDefaultEffort),
      });
    }
    return selectable;
  }, [claudeDefaultModel, claudeDefaultEffort, claudeModels]);

  const codexAvailableModels = React.useMemo(() => {
    const openaiMark = <ModelMark kind="openai" />;
    const selectable: PickerModel[] = CODEX_MODELS.filter((m) => m.composerSelectable).map((m) => ({
      id: m.id,
      label: m.label,
      description: m.description,
      isDefault: m.id === codexDefaultModel,
      other: m.other,
      icon: openaiMark,
      group: 'OpenAI',
      efforts: effortsForCodexModel(m.id, levels),
      defaultEffort: codexDefaultEffortForModel(m.id, codexDefaultEffort, levels),
    }));
    if (!selectable.some((m) => m.id === codexDefaultModel)) {
      selectable.push({
        id: codexDefaultModel,
        label: formatCodexModelLabel(codexDefaultModel),
        isDefault: true,
        icon: openaiMark,
        group: 'OpenAI',
        efforts: effortsForCodexModel(codexDefaultModel, levels),
        defaultEffort: codexDefaultEffortForModel(codexDefaultModel, codexDefaultEffort, levels),
      });
    }
    return selectable;
  }, [codexDefaultModel, codexDefaultEffort, levels]);

  const models = React.useMemo(() => {
    const endpointMark = <ModelMark kind="endpoint" />;
    const antigravityMark = <ModelMark kind="antigravity" />;
    const inklingMark = <ModelMark kind="inkling" />;
    // Inkling is a local model for sessions, offered when its CLI is installed; a project's coordinator needs more.
    return [
      ...claudeAvailableModels,
      ...codexAvailableModels,
      ...ANTIGRAVITY_MODELS.map((m) => ({
        id: m.id,
        label: m.label,
        description: m.description,
        isDefault: m.id === antigravityDefaultModel,
        icon: antigravityMark,
        group: 'Google',
        efforts: m.efforts,
        defaultEffort: m.defaultEffort,
      })),
      ...(inkling?.installed && !coordinator ? INKLING_MODELS.map((m) => ({
        id: m.id,
        label: m.label,
        description: inkling.serverReachable ? m.description : `Its model server at ${inkling.baseUrl} is not answering`,
        isDefault: false,
        icon: inklingMark,
        group: 'Local',
      })) : []),
      ...claudeEndpoints.map((option) => ({ ...endpointModelOption(option, false), icon: endpointMark, group: ENDPOINT_GROUP })),
    ];
  }, [claudeAvailableModels, codexAvailableModels, claudeEndpoints, inkling, coordinator, antigravityDefaultModel]);

  // Full effort columns per provider group so the 2D pad shows each model's
  // supported subset along one shared horizontal effort axis.
  const effortsByGroup = React.useMemo(() => ({
    Claude: CLAUDE_EFFORTS.map((e) => ({ ...e, isDefault: e.id === (claudeDefaultEffort ?? DEFAULT_CLAUDE_EFFORT) })),
    OpenAI: codexEffortColumns(levels).map((e) => ({
      id: e.id,
      label: e.label,
      description: e.description,
      isDefault: e.id === codexDefaultEffort,
    })),
    Google: (['low', 'medium', 'high', 'xhigh'] as const).map((effortId) => ({
      id: effortId,
      label: ANTIGRAVITY_EFFORT_LABELS[effortId] ?? effortId,
      isDefault: effortId === 'high',
    })),
  }), [claudeDefaultEffort, codexDefaultEffort, levels]);

  const defaults = React.useMemo<LaunchDefaults>(() => ({
    claudeModel: claudeDefaultModel,
    ...(claudeDefaultEffort ? { claudeEffort: claudeDefaultEffort } : {}),
    codexModel: codexDefaultModel,
    codexEffort: codexDefaultEffort,
    codexLevels: levels,
    codexEffortConfigured: !coordinator && configuredStandaloneCodexEffort !== undefined,
    antigravityModel: antigravityDefaultModel,
  }), [levels, claudeDefaultModel, claudeDefaultEffort, codexDefaultModel, codexDefaultEffort, coordinator, configuredStandaloneCodexEffort, antigravityDefaultModel]);

  return { models, effortsByGroup, note: claudeModels.note, defaults, endpoints: claudeEndpoints };
}

/** The efforts the chosen provider's model takes; empty for a model with none. */
export function effortsFor(provider: Provider, model: string | null, defaults: LaunchDefaults): readonly string[] {
  if (provider === 'antigravity') return antigravityModelEntry(model ?? defaults.antigravityModel)?.efforts ?? [];
  if (provider === 'codex') return effortsForCodexModel(model ?? defaults.codexModel, defaults.codexLevels);
  if (provider === 'claude') return effortsForClaudeModel(model ?? defaults.claudeModel);
  return [];
}

/** The model a picker shows as chosen. */
export function pickerSelectedModel(
  { provider, model, endpointModel }: { provider: Provider; model: string | null; endpointModel: string | null },
  defaults: LaunchDefaults,
): string {
  if (endpointModel) return endpointModel;
  if (provider === 'codex') return model ?? defaults.codexModel;
  if (provider === 'antigravity') return antigravityModelEntry(model)?.id ?? defaults.antigravityModel;
  if (provider === 'inkling') return DEFAULT_INKLING_MODEL_ID;
  return model ?? defaults.claudeModel;
}

/**
 * The provider, model and effort fields of `/api/conv/create` for a pick:
 * no `model` for Claude Code's own default, Antigravity's thinking level in
 * its model id, and an effort only where the provider takes one.
 */
export function launchModelRequest({ provider, model, effort, endpoint, defaults, coordinator = false }: {
  provider: Provider;
  model: string | null | undefined;
  effort: string | null | undefined;
  /** The saved endpoint's model when the pick is one: a Claude session on that server. */
  endpoint: string | null | undefined;
  defaults: LaunchDefaults;
  coordinator?: boolean;
}): { provider: Provider; model?: string; reasoningEffort?: string } {
  const providerFallbackModel = provider === 'codex'
    ? defaults.codexModel
    : provider === 'opencode'
      ? DEFAULT_OPENCODE_MODEL_ID
      : provider === 'antigravity'
        ? defaults.antigravityModel
        : provider === 'inkling'
          ? DEFAULT_INKLING_MODEL_ID
          : endpoint || defaults.claudeModel;
  // Antigravity names the model and its thinking level in one id.
  const fallbackModel = provider === 'antigravity'
    ? antigravityModelId(model || providerFallbackModel, effort ?? undefined)
    : model || providerFallbackModel;
  // No --model at all lets the Claude CLI pick its own default.
  const requestModel = fallbackModel === CLAUDE_CLI_DEFAULT_MODEL ? undefined : fallbackModel;
  const requestedEffort = effort ?? (
    provider === 'codex' && (coordinator || defaults.codexEffortConfigured)
      ? codexDefaultEffortForModel(fallbackModel, defaults.codexEffort, defaults.codexLevels)
      : undefined
  );
  const claudeEffort = effort ?? claudeDefaultEffortForModel(fallbackModel, defaults.claudeEffort);
  return {
    provider,
    ...(requestModel ? { model: requestModel } : {}),
    ...(provider === 'codex' && requestedEffort
      ? { reasoningEffort: requestedEffort }
      : provider === 'claude' && !endpoint && claudeEffort !== DEFAULT_CLAUDE_EFFORT
        ? { reasoningEffort: claudeEffort }
        : {}),
  };
}
