import { type JSX, useState } from 'react';
import { ChevronDown, Folder } from 'lucide-react';
import { usePreferencesContext } from '../../contexts/PreferencesContext';
import { saveLaunchFolder } from '../../utils/launch-folder';
import { BTN, INPUT } from '../Settings/settings-ui';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

/** The folder every session starts in, beside the model in the first message box. */
export function LaunchFolder(): JSX.Element {
  const { serverConfig, setServerConfig } = usePreferencesContext();
  const folder = serverConfig?.defaultWorkingDirectory?.trim() ?? '';
  const name = /^~?\/?$/.test(folder) ? 'Home folder' : folder.replace(/\/+$/, '').split('/').at(-1);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const toggle = (next: boolean): void => { setOpen(next); setDraft(folder || '~'); setError(null); };
  const save = async (): Promise<void> => {
    if (saving) return;
    if (draft.trim() === folder) { toggle(false); return; }
    setSaving(true);
    try {
      setServerConfig((await saveLaunchFolder(draft.trim())).server || null);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Folder agents work in: ${folder || 'home folder'}`} data-testid="first-folder" className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12.5px] text-fg-2 hover:bg-surface-2 hover:text-fg">
          <Folder size={14} className="shrink-0" aria-hidden />
          {/* On a phone the model needs the width, so the folder is its icon. */}
          <span className="hidden whitespace-nowrap sm:inline">{name}</span>
          <ChevronDown size={14} className="hidden shrink-0 text-fg-3 sm:block" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="z-[100] w-80 max-w-[calc(100vw-24px)] rounded-lg border border-line bg-surface p-3 shadow-none">
        {/* The popover is drawn inside the message box's React tree, so its submit must not reach it. */}
        <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); void save(); }}>
          <label htmlFor="first-folder-path" className="text-[13px] font-medium text-fg">Folder agents work in</label>
          <div className="flex gap-2">
            <input
              id="first-folder-path" data-testid="first-folder-path" value={draft} spellCheck={false} autoCapitalize="off" autoComplete="off"
              onChange={(event) => { setDraft(event.target.value); setError(null); }}
              aria-invalid={error ? true : undefined} aria-describedby={error ? 'first-folder-error' : undefined}
              className={`${INPUT} min-w-0 flex-1 font-mono`}
            />
            <button type="submit" disabled={saving} className={BTN}>Save</button>
          </div>
          {error && <p id="first-folder-error" role="alert" className="break-words text-[12.5px] text-rose-300">{error}</p>}
        </form>
      </PopoverContent>
    </Popover>
  );
}
