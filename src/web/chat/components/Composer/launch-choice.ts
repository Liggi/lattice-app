/**
 * A pick in the model menu, held apart from any screen: the provider, its
 * model and effort (null is the provider's default), or a saved endpoint.
 * The New screen keeps its own state, tied to the address; other places that
 * start a session hold one of these and turn it into the create call's fields
 * with `launchChoiceRequest`.
 */

import type { ComposerRuntimeConfig } from '@liggi/agent-ui-toolkit';
import type { Provider } from '@/types/unified-messages';
import {
  ENDPOINT_GROUP,
  effortsFor,
  launchModelRequest,
  pickerSelectedModel,
  providerForGroup,
  settingsDefaultProvider,
  type LaunchDefaults,
} from './launch-models';

export interface LaunchChoice {
  provider: Provider;
  model: string | null;
  effort: string | null;
  /** A saved endpoint's model: a Claude session on that server. */
  endpointModel: string | null;
}

type PickerModel = NonNullable<ComposerRuntimeConfig['availableModels']>[number];

/** What Settings' "New sessions start with" names, as the New screen reads it. */
export function defaultLaunchChoice(
  server: { defaultProvider?: string; defaultEndpointModel?: string } | null | undefined,
  inklingInstalled: boolean,
  endpoints: ReadonlyArray<{ model: string }>,
): LaunchChoice {
  const endpointModel = server?.defaultProvider === 'endpoint'
    ? endpoints.find((candidate) => candidate.model === server.defaultEndpointModel)?.model ?? null
    : null;
  return { provider: settingsDefaultProvider(server?.defaultProvider, inklingInstalled), model: null, effort: null, endpointModel };
}

/** Drops an effort the chosen model does not take. */
function withValidEffort(choice: LaunchChoice, defaults: LaunchDefaults): LaunchChoice {
  if (choice.effort === null || effortsFor(choice.provider, choice.model, defaults).includes(choice.effort)) return choice;
  return { ...choice, effort: null };
}

/** A model row picked: another provider or an endpoint starts from that provider's default effort. */
export function pickLaunchModel(choice: LaunchChoice, models: PickerModel[], model: string | null, optionId: string | undefined, defaults: LaunchDefaults): LaunchChoice {
  const option = models.find((candidate) => candidate.id === optionId);
  if (!option) return choice;
  if (option.group === ENDPOINT_GROUP) return { provider: 'claude', model: null, effort: null, endpointModel: option.id };
  const provider = providerForGroup(option.group);
  if (provider !== choice.provider || choice.endpointModel) return { provider, model, effort: null, endpointModel: null };
  return withValidEffort({ ...choice, model }, defaults);
}

/** An effort picked; on another provider's tab it moves to that provider's default model. */
export function pickLaunchEffort(choice: LaunchChoice, effort: string | null, group: string | undefined, defaults: LaunchDefaults): LaunchChoice {
  if (group && group !== ENDPOINT_GROUP) {
    const provider = providerForGroup(group);
    if (provider !== choice.provider || choice.endpointModel) return { provider, model: null, effort, endpointModel: null };
  }
  return withValidEffort({ ...choice, effort }, defaults);
}

/** A cell of the model-by-effort pad picked. */
export function pickLaunchModelAndEffort(choice: LaunchChoice, models: PickerModel[], model: string | null, effort: string | null, optionId: string, defaults: LaunchDefaults): LaunchChoice {
  const option = models.find((candidate) => candidate.id === optionId);
  if (!option) return choice;
  if (option.group === ENDPOINT_GROUP) return { provider: 'claude', model: null, effort: null, endpointModel: option.id };
  return withValidEffort({ provider: providerForGroup(option.group), model, effort, endpointModel: null }, defaults);
}

/** The create call's provider, model and effort for a choice, as the New screen sends them. */
export function launchChoiceRequest(choice: LaunchChoice, defaults: LaunchDefaults): ReturnType<typeof launchModelRequest> {
  return launchModelRequest({
    provider: choice.provider,
    model: pickerSelectedModel(choice, defaults),
    effort: choice.effort,
    endpoint: choice.endpointModel,
    defaults,
  });
}
