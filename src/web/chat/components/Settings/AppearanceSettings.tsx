import type { JSX } from 'react';
import { setPixels, usePixels } from '../../utils/pixels';
import { setClassic, useClassic } from '../Visualiser/Scenes/classic';
import { chooseDefault, chooseDefaultVariant, defaultVariant, useAvailableViews, useDefaultVariant, useDefaultView } from '../../views/choice';
import { viewOf } from '../../views/registry';
import { Switch } from '../Feedback/FeedbackSettingsSection';
import { Segmented, SettingsGroup, SettingsRow } from './settings-ui';

/** How Lattice looks in this browser. A choice shows at once. */
export function AppearanceSettings(): JSX.Element {
  const pixels = usePixels();
  const classic = useClassic();
  const views = useAvailableViews(), { view } = useDefaultView(), world = useDefaultVariant('pixel-art');
  return (
    <SettingsGroup title="Appearance" testId="settings-appearance">
      <SettingsRow
        label="Pixel art"
        description="Show Home, scenes and illustrations in this browser"
        control={<Switch checked={pixels} onChange={setPixels} label="Pixel art" testId="settings-pixels-switch" />}
        testId="settings-pixels"
      />
      {views.length > 1 && (
        <SettingsRow
          label="Default view"
          description="Unless you choose another from a project’s menu"
          control={<Segmented label="Default view" value={view} options={views.map((each) => [each, viewOf(each).name] as const)} onChange={(next) => chooseDefault({ view: next, variant: defaultVariant(next) })} />}
          wideControl
          testId="settings-view"
        />
      )}
      {pixels && (
        <SettingsRow
          label="Pixel Art world"
          description="Where Pixel Art opens, unless a project has its own"
          control={<Segmented label="Pixel Art world" value={world} options={Object.entries(viewOf('pixel-art').variants!).map(([id, { name }]) => [id, name] as const)} onChange={(next) => chooseDefaultVariant('pixel-art', next)} />}
          wideControl
          testId="settings-world"
        />
      )}
      {pixels && (
        <SettingsRow
          label="Talk in the scene"
          description="Read and reply in the Pixel Art world, not only in the transcript"
          control={<Switch checked={!classic} onChange={(on) => setClassic(!on)} label="Talk in the scene" testId="settings-scene-talk-switch" />}
          testId="settings-scene-talk"
        />
      )}
    </SettingsGroup>
  );
}
