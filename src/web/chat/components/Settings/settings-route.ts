import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Boxes, Cpu, MonitorCog, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { planSignInWaiting } from './ChatGPTPlanCard';

export type SettingsSectionId = 'general' | 'models' | 'background' | 'system';

/** The Settings page's sections, in the order the nav lists them. */
export const SETTINGS_SECTIONS: ReadonlyArray<{ id: SettingsSectionId; label: string; icon: LucideIcon }> = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'models', label: 'Models', icon: Boxes },
  { id: 'background', label: 'Background', icon: Cpu },
  { id: 'system', label: 'System', icon: MonitorCog },
];

/** Sections that were merged into another; old links land on the one that holds them now. */
export const MOVED_SECTIONS: Readonly<Record<string, SettingsSectionId>> = { providers: 'models', endpoints: 'models' };

export function isSettingsSection(value: string | undefined): value is SettingsSectionId {
  return SETTINGS_SECTIONS.some((section) => section.id === value);
}

/** Where Back from Settings goes: the page Settings was opened from, carried in history state. */
export interface SettingsLocationState { from?: string }

export function settingsPath(section: SettingsSectionId = 'general'): string {
  return `/settings/${section}`;
}

/** Opens Settings at a section, remembering the page it was opened from for Back. */
export function useOpenSettings(): (section?: SettingsSectionId) => void {
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback((section: SettingsSectionId = 'general') => {
    const onSettings = location.pathname.startsWith('/settings');
    const from = onSettings
      ? (location.state as SettingsLocationState | null)?.from
      : `${location.pathname}${location.search}`;
    void navigate(settingsPath(section), { state: { from } satisfies SettingsLocationState });
  }, [location, navigate]);
}

let resumedSignIn = false;

/**
 * A ChatGPT plan sign-in started on another device waits for its pasted
 * address across a reload; this reopens Settings at Background once per page
 * load so the paste box is there.
 */
export function useResumePlanSignIn(): void {
  const openSettings = useOpenSettings();
  useEffect(() => {
    if (resumedSignIn || !planSignInWaiting()) return;
    resumedSignIn = true;
    openSettings('background');
  }, [openSettings]);
}
