import { type JSX, useState } from 'react';
import { CircleArrowUp } from 'lucide-react';
import { useUpdateStatus } from '../../hooks/useUpdateStatus';
import { UpdateDialog } from './UpdateDialog';
import { BTN_PRIMARY, SettingsGroup, SettingsRow } from '../Settings/settings-ui';

/** A sidebar footer row when a newer Lattice is out; nothing otherwise. */
export function UpdateNotice(): JSX.Element | null {
  const status = useUpdateStatus();
  const [open, setOpen] = useState(false);
  if (!status?.latest) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        data-testid="sidebar-update-notice"
        className="flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm text-fg-2 transition-colors hover:bg-surface hover:text-fg cursor-pointer"
      >
        {/* The cards' 28px icon column, so it lines up with the rows above. */}
        <span className="flex w-7 shrink-0 justify-center"><CircleArrowUp size={16} className="text-accent" /></span>
        <span>
          {status.phase === 'installing' ? `Installing Lattice ${status.latest}` : `Lattice ${status.latest} is available`}
        </span>
      </button>
      {open && <UpdateDialog status={status} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Settings → System: which version this is and, when there is one, the newer one. */
export function UpdateSettingsSection(): JSX.Element | null {
  const status = useUpdateStatus();
  const [open, setOpen] = useState(false);
  if (!status) return null;
  const source = status.install.kind === 'source' && !status.preview;
  return (
    <>
    <SettingsGroup title="Version" testId="settings-update">
      <SettingsRow
        label="Lattice"
        description={status.latest
          ? `Lattice ${status.latest} is available`
          : source
            ? 'Source checkout, update with git'
            : status.checkedAt
              ? 'Up to date, Lattice checks for a new version once a day'
              : 'Lattice checks npm for a new version once a day'}
        control={(
          <>
            <span className="font-mono text-[12.5px] text-fg-2" data-testid="settings-version">{status.current}</span>
            {status.latest && (
              <button onClick={() => setOpen(true)} className={BTN_PRIMARY}>
                <CircleArrowUp size={14} />
                See what&apos;s new
              </button>
            )}
          </>
        )}
      />
    </SettingsGroup>
    {open && status.latest && <UpdateDialog status={status} onClose={() => setOpen(false)} />}
    </>
  );
}
