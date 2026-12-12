import type { FeaturesConfig } from '@/types/config.js';
import { ConfigService } from './config-service.js';

export type Feature = keyof FeaturesConfig;

/**
 * Whether an opt-in feature (`features.*` in config.json) is on. Closed by
 * default: unset, unreadable or not yet loaded all answer false. Read per
 * call, so a change in Settings or config.json applies at once.
 */
export function isFeatureOn(feature: Feature): boolean {
  try {
    return ConfigService.getInstance().getConfig().features?.[feature] === true;
  } catch {
    return false;
  }
}
