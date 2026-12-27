/**
 * An outside source's mark in the Inbox: the source's own logo when its
 * plugin serves one (its own animated mark), else a bot glyph on a
 * bone tile, so a source's task never reads as one of the user's projects,
 * whose marks are tinted glass. Beside a section heading it is `quiet`
 * (dimmed), so the user's own projects lead the list.
 */

import { type JSX, useState } from 'react';
import { Bot } from 'lucide-react';

const BONE = '#e8e1d3';

export function ProviderMark({ icon, src, size = 20, quiet = false }: { icon: 'fleet'; src?: string; size?: 16 | 20 | 26; quiet?: boolean }): JSX.Element | null {
  const [failed, setFailed] = useState(false);
  if (icon !== 'fleet') return null;
  const radius = size <= 16 ? 'rounded-[4px]' : size <= 20 ? 'rounded-[6px]' : 'rounded-[7px]';
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden="true"
        data-provider-mark={icon}
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className={`shrink-0 object-cover ${radius}`}
        style={{ width: size, height: size, opacity: quiet ? 0.8 : 1 }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-provider-mark={icon}
      className={`flex shrink-0 items-center justify-center ${radius}`}
      style={quiet
        ? { width: size, height: size, background: 'rgb(var(--bone-rgb, 232 225 211) / 0.13)', boxShadow: 'inset 0 0 0 1px rgb(var(--bone-rgb, 232 225 211) / 0.10)', color: 'rgb(var(--bone-rgb, 232 225 211) / 0.78)' }
        : { width: size, height: size, background: BONE, color: '#1d1a17' }}
    >
      <Bot size={Math.round(size * 0.7)} strokeWidth={size <= 16 ? 2.1 : 2} />
    </span>
  );
}
