import { type JSX, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { AppearanceSettings } from './AppearanceSettings';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import type { ClaudeEndpointSetting } from '../../services/api/types';
import { NotificationsSettingsSection } from './NotificationsSettingsSection';
import { DefaultModelPicker, defaultChoiceFrom, defaultChoiceUpdate, type DefaultChoice } from './DefaultModelPicker';
import { ErrorText, INPUT, SavedTick, SettingsGroup, SettingsRow } from './settings-ui';
import { Switch } from '../Feedback/FeedbackSettingsSection';
import type { FeaturesConfig } from '@/types/config';

const SAVED_SHOWN_MS = 1_800;

/** Shows "Saved" for a moment after each save. */
function useSavedFlash(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [shown, () => {
    setShown(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShown(false), SAVED_SHOWN_MS);
  }];
}

/** Defaults for new sessions, which save as they change, then notifications on this device. */
export function GeneralSection(): JSX.Element {
  const { setServerConfig } = usePreferencesContext();
  const [loaded, setLoaded] = useState(false);
  const [choice, setChoice] = useState<DefaultChoice>({ provider: 'claude', model: '' });
  const [endpoints, setEndpoints] = useState<ClaudeEndpointSetting[]>([]);
  const [folder, setFolder] = useState('');
  const savedFolder = useRef('');
  const [modelError, setModelError] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [checkingFolder, setCheckingFolder] = useState(false);
  const [modelSaved, flashModelSaved] = useSavedFlash();
  const [folderSaved, flashFolderSaved] = useSavedFlash();

  useEffect(() => {
    api.getConfig().then((config) => {
      setChoice(defaultChoiceFrom(config.server));
      setEndpoints(config.claudeEndpoints ?? []);
      setFolder(config.server?.defaultWorkingDirectory || '');
      savedFolder.current = config.server?.defaultWorkingDirectory || '';
      setLoaded(true);
    }).catch((err: unknown) => {
      setModelError(`Could not load settings: ${err instanceof Error ? err.message : String(err)}`);
    });
  }, []);

  const saveChoice = async (next: DefaultChoice): Promise<void> => {
    const previous = choice;
    setChoice(next);
    setModelError(null);
    try {
      // '' clears a saved Claude model: the merge keeps a key that is left out.
      const updated = await api.updateConfig({ server: defaultChoiceUpdate(next) });
      setServerConfig(updated.server || null);
      flashModelSaved();
    } catch (err) {
      setChoice(previous);
      setModelError(`Could not save the model: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const saveFolder = async (): Promise<void> => {
    const next = folder.trim();
    if (next === savedFolder.current || checkingFolder) return;
    setFolderError(null);
    setCheckingFolder(true);
    try {
      if (next) {
        try {
          await api.listDirectory({ path: next });
        } catch (err) {
          setFolderError(`Can't use this folder: ${err instanceof Error ? err.message : `not found: ${next}`}`);
          return;
        }
      }
      const updated = await api.updateConfig({ server: { defaultWorkingDirectory: next } });
      savedFolder.current = next;
      setFolder(next);
      setServerConfig(updated.server || null);
      flashFolderSaved();
    } catch (err) {
      setFolderError(`Could not save the folder: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCheckingFolder(false);
    }
  };

  return (
    <>
      <SettingsGroup title="Defaults" testId="settings-defaults">
        <SettingsRow
          label="New sessions start with"
          wideControl
          control={(
            <>
              <SavedTick show={modelSaved} testId="settings-model-saved" />
              <DefaultModelPicker value={choice} endpoints={endpoints} disabled={!loaded} onChange={(next) => void saveChoice(next)} />
            </>
          )}
        >
          {modelError && <ErrorText>{modelError}</ErrorText>}
        </SettingsRow>
        <SettingsRow
          label="Launch folder"
          labelFor="settings-launch-folder"
          wideControl
          control={(
            <>
              <SavedTick show={folderSaved} testId="settings-launch-folder-saved" />
              <input
                id="settings-launch-folder"
                data-testid="settings-launch-folder"
                value={folder}
                disabled={!loaded}
                onChange={(e) => { setFolder(e.target.value); setFolderError(null); }}
                onBlur={() => void saveFolder()}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveFolder(); } }}
                aria-invalid={folderError ? true : undefined}
                placeholder="~"
                spellCheck={false}
                autoCapitalize="off"
                className={`${INPUT} sm:w-[280px] ${folderError ? '!border-rose-400/70' : ''}`}
              />
            </>
          )}
        >
          {folderError && <ErrorText>{folderError}</ErrorText>}
        </SettingsRow>
      </SettingsGroup>

      <div className="pt-7"><AppearanceSettings /></div>

      <div className="pt-7"><FeaturesGroup /></div>

      <NotificationsSettingsSection />
    </>
  );
}

const FEATURES: Array<{ key: keyof FeaturesConfig; label: string; description: string }> = [
  { key: 'screenAnnotations', label: 'Annotate the screen', description: 'Pin a note with a screenshot on any page, then hand it to an agent to fix' },
  { key: 'historySearch', label: 'Search past messages', description: 'Index your history on this machine so ⌘K finds messages, reports and project notes' },
];

/** The opt-in features, each off until turned on here; they apply at once, with no restart. */
function FeaturesGroup(): JSX.Element {
  const { features, setFeaturesFrom } = usePreferencesContext();
  const [saving, setSaving] = useState<keyof FeaturesConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (key: keyof FeaturesConfig, next: boolean): Promise<void> => {
    setSaving(key); setError(null);
    try {
      setFeaturesFrom(await api.updateConfig({ features: { [key]: next } }));
    } catch (err) {
      setError(`Could not save: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(null);
    }
  };

  return (
    <SettingsGroup title="Features" testId="settings-features">
      {FEATURES.map(({ key, label, description }) => (
        <SettingsRow
          key={key}
          label={label}
          description={description}
          testId={`settings-feature-${key}`}
          control={<Switch checked={features[key] === true} disabled={saving !== null} onChange={(next) => void toggle(key, next)} label={label} testId={`settings-feature-switch-${key}`} />}
        />
      ))}
      {error && <ErrorText>{error}</ErrorText>}
    </SettingsGroup>
  );
}
