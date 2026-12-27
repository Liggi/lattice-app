import { type JSX, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { api } from '../../services/api';
import { useFeedbackDrafts, useFeedbackStatus, useInvalidateFeedback } from '../../hooks/useFeedback';
import { FeedbackDialog } from './FeedbackDialog';
import { BTN, Disclosure, ErrorText, SettingsGroup, SettingsRow } from '../Settings/settings-ui';

/** An on/off switch; the label beside it names what it controls. */
export function Switch({ checked, onChange, disabled, label, testId }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  testId?: string;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      data-testid={testId}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-[var(--color-fg-strong)]' : 'bg-[var(--color-raised)]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-[18px] bg-[var(--color-on-solid)]' : 'translate-x-[2px] bg-fg-2'
        }`}
      />
    </button>
  );
}

/** Settings → System: turning feedback on, writing it, and drafts waiting to be sent. */
export function FeedbackSettingsSection(): JSX.Element {
  const status = useFeedbackStatus();
  const enabled = status?.enabled === true;
  const drafts = useFeedbackDrafts(enabled);
  const invalidate = useInvalidateFeedback();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ draftId: string | null; conversationId: string | null } | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);

  const save = async (settings: { enabled: boolean }) => {
    setSaving(true);
    setError(null);
    try {
      await api.updateFeedbackSettings(settings);
      await invalidate();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <SettingsGroup
      title="Feedback"
      testId="feedback-settings"
    >
      <SettingsRow
        label="Allow agent feedback drafts"
        description="Nothing sends until you review it"
        control={(
          <Switch
            checked={enabled}
            disabled={!status || saving}
            onChange={(next) => void save({ enabled: next })}
            label="Allow agent feedback drafts"
            testId="feedback-enabled-switch"
          />
        )}
      >
        {status?.collectorProblem && <ErrorText>{status.collectorProblem}</ErrorText>}
        {error && <ErrorText>{error}</ErrorText>}
      </SettingsRow>
      {enabled && (
        <SettingsRow
          label="Write feedback"
          description="What went wrong or could be better in Lattice"
          control={(
            <button onClick={() => setDialog({ draftId: null, conversationId: null })} className={BTN} data-testid="feedback-write">
              <MessageSquare size={14} />
              <span>Write</span>
            </button>
          )}
        />
      )}
      {enabled && drafts.length > 0 && (
        <Disclosure label={`Drafts (${drafts.length})`} open={draftsOpen} onToggle={() => setDraftsOpen(!draftsOpen)} testId="feedback-drafts-toggle">
          {drafts.map((draft) => (
            <div key={draft.id} className="flex items-center justify-between gap-x-6 gap-y-2 py-3" data-testid="feedback-drafts">
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-[13.5px] text-fg break-words">{draft.message}</p>
                {!draft.sendable && <p className="mt-0.5 text-[12.5px] text-amber-300">Made for a different destination, it can only be deleted</p>}
                {draft.lastError && draft.sendable && <p className="mt-0.5 text-[12.5px] text-rose-300">Not sent. {draft.lastError.message}</p>}
              </div>
              <button
                onClick={() => setDialog({ draftId: draft.id, conversationId: draft.conversationId })}
                className={`${BTN} max-sm:min-h-11`}
              >
                Review
              </button>
            </div>
          ))}
        </Disclosure>
      )}
    </SettingsGroup>
      <FeedbackDialog
        isOpen={dialog !== null}
        onClose={() => setDialog(null)}
        conversationId={dialog?.conversationId ?? null}
        draftId={dialog?.draftId ?? null}
        screen="settings"
      />
    </>
  );
}
