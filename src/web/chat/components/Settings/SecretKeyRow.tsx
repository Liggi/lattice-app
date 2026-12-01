import { type JSX, type ReactNode, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { BTN, BTN_PRIMARY, ErrorText, FormCard, MoreMenu, SettingsRow, StatusLine } from './settings-ui';

interface SecretKeyRowProps {
  id: string;
  label: string;
  description?: ReactNode;
  placeholder: string;
  /** Whether a key is saved on the server. The key itself is never sent to the page. */
  configured: boolean;
  /** Where the key in use comes from when none is saved here; `missing-file` when config names a key file that is not there. */
  outside?: 'env' | 'file' | 'missing-file' | null;
  /** A string replaces the saved key; null removes it. */
  onSave: (value: string | null) => Promise<void>;
  /** A glyph tile; `null` for none, as in a list where every row is a key. */
  icon?: ReactNode | null;
  /** `inline`: a quiet sub-row inside another row (a provider's key), with no tile. */
  variant?: 'row' | 'inline';
  /** Opens with the editor showing, as when a menu item asked for it. */
  startEditing?: boolean;
  /** Called when the editor closes without saving, so a parent can hide an inline row it opened. */
  onClose?: () => void;
  /** The parent row's menu holds Change and Remove, so this row shows only the key's state. */
  hideControls?: boolean;
}

/**
 * An API key the page can set but never read back, as one row: where the key
 * comes from under its name, and the field only once Add key or Change key opens it.
 */
export function SecretKeyRow({ id, label, description, placeholder, configured, outside, onSave, icon, variant = 'row', startEditing = false, onClose, hideControls = false }: SecretKeyRowProps): JSX.Element {
  const [editing, setEditing] = useState(startEditing);
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = (): void => { setEditing(false); setValue(''); setShow(false); setError(null); };
  const cancel = (): void => { close(); onClose?.(); };

  const save = async (next: string | null): Promise<void> => {
    setBusy(next === null ? 'remove' : 'save');
    setError(null);
    try {
      await onSave(next);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the key');
    } finally {
      setBusy(null);
    }
  };

  const state = configured
    ? <StatusLine tone="ok" text="Saved" testId={`${id}-saved`} />
    : outside === 'missing-file'
      ? <StatusLine tone="warn" text="Key file missing" testId={`${id}-missing`} />
      : outside
        ? <StatusLine tone="ok" text={outside === 'env' ? 'From environment' : 'From key file'} />
        : <StatusLine tone="off" text="Not set" />;
  const hasKey = configured || outside === 'env' || outside === 'file';

  const controls = editing || hideControls ? undefined : (
        <>
          {busy === 'remove' && <Loader2 size={14} className="animate-spin text-fg-3" aria-label="Removing" />}
          {hasKey ? (
            <MoreMenu
              label={`More ${label} key actions`}
              testId={`${id}-more`}
              items={[
                { label: 'Change key', disabled: busy !== null, onSelect: () => setEditing(true), testId: `${id}-change` },
                ...(configured ? [{ label: 'Remove key', destructive: true, disabled: busy !== null, onSelect: () => void save(null), testId: `${id}-remove` }] : []),
              ]}
            />
          ) : (
            <button type="button" onClick={() => setEditing(true)} disabled={busy !== null} className={BTN} data-testid={`${id}-add`}>Add key</button>
          )}
        </>
  );

  const editor = (
    <>
      {editing && (
        <FormCard
          footer={(
            <>
              <button type="button" onClick={cancel} disabled={busy !== null} className={BTN}>Cancel</button>
              <button type="button" onClick={() => void save(value.trim())} disabled={busy !== null || !value.trim()} className={BTN_PRIMARY}>
                {busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : 'Save key'}
              </button>
            </>
          )}
        >
          <label htmlFor={id} className="block text-[12.5px] font-medium text-fg-2">{hasKey ? `New ${label} key` : `${label} key`}</label>
          <div className="flex h-8 overflow-hidden rounded-md border border-line-2 bg-surface-2 focus-within:border-accent">
            <input
              id={id}
              type={show ? 'text' : 'password'}
              value={value}
              autoFocus
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && value.trim()) void save(value.trim());
                if (e.key === 'Escape') cancel();
              }}
              placeholder={placeholder}
              aria-label={`${label} key`}
              autoComplete="off"
              disabled={busy !== null}
              className="min-w-0 flex-1 bg-transparent px-2.5 font-mono text-[12.5px] text-fg placeholder:font-sans placeholder:text-fg-3 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              aria-label={show ? 'Hide key' : 'Show key'}
              className="flex w-9 shrink-0 items-center justify-center border-l border-line-2 text-fg-3 hover:bg-white/[0.04] hover:text-fg transition-colors cursor-pointer"
            >
              {show ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          {error && <ErrorText>{error}</ErrorText>}
        </FormCard>
      )}
      {!editing && error && <ErrorText>{error}</ErrorText>}
    </>
  );

  if (variant === 'inline') {
    return (
      <div className="space-y-3" data-testid={`${id}-row`}>
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-[13px] text-fg-2">API key</span>
          <div className="flex shrink-0 items-center gap-3 text-[13px]">
            {state}
            {controls}
          </div>
        </div>
        {editor}
      </div>
    );
  }

  return (
    <SettingsRow
      label={label}
      description={description ? <><span className="block">{state}</span><span className="mt-0.5 block">{description}</span></> : state}
      testId={`${id}-row`}
      icon={icon === null ? undefined : icon ?? <KeyRound size={16} />}
      stackOnPhone={!hasKey}
      control={controls}
    >
      {editing || error ? editor : null}
    </SettingsRow>
  );
}
