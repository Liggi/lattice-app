/**
 * The item a new session was started from (a Feed story, say), shown just
 * above the New screen's composer: where it came from and its title, a link
 * back when the plugin gave one, and a × that starts a plain session instead.
 * The pointer the agent reads rides in the preamble, not here.
 */
import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import type { SessionOrigin } from '@/types/session-origin';

export function SessionOriginStrip({ origin, onClear, disabled }: { origin: SessionOrigin; onClear: () => void; disabled?: boolean }): JSX.Element {
  return (
    <div
      data-testid="session-origin"
      className="mb-2 flex items-start gap-2 rounded-[10px] border border-line bg-surface py-1.5 pl-3 pr-1"
    >
      <div className="min-w-0 flex-1 py-1 text-[13px] leading-[1.4]">
        <span className="mr-2 text-fg-3">{origin.source}</span>
        {origin.href ? (
          <Link to={origin.href} className="!text-fg-2 !no-underline hover:!text-fg [overflow-wrap:anywhere]" data-testid="session-origin-link">
            {origin.label}
          </Link>
        ) : (
          <span className="text-fg-2 [overflow-wrap:anywhere]">{origin.label}</span>
        )}
      </div>
      <button
        type="button"
        onClick={onClear}
        disabled={disabled}
        aria-label={`Start without the ${origin.source} item`}
        title="Start without it"
        data-testid="session-origin-clear"
        className="flex size-10 md:size-7 shrink-0 items-center justify-center ui-icon-btn touch-manipulation"
      >
        <X size={15} />
      </button>
    </div>
  );
}
