import type { JSX } from 'react';
import { setPixels, usePixels } from '../../utils/pixels';
import { Switch } from '../Feedback/FeedbackSettingsSection';
import { SettingsGroup, SettingsRow } from './settings-ui';

/** How Lattice looks in this browser. A choice shows at once. */
export function AppearanceSettings(): JSX.Element {
  const pixels = usePixels();
  return (
    <SettingsGroup title="Appearance" testId="settings-appearance">
      <SettingsRow
        label="Pixel art"
        description="Show Home, scenes and illustrations in this browser"
        control={<Switch checked={pixels} onChange={setPixels} label="Pixel art" testId="settings-pixels-switch" />}
        testId="settings-pixels"
      />
    </SettingsGroup>
  );
}
