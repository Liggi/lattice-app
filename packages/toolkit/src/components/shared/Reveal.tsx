import React, { useEffect, useState } from 'react';
import { cn } from '../../utils/cn.js';
import { REVEAL_MS } from '../../utils/disclosure-anchor.js';

/**
 * A disclosure's body. It mounts when opened and grows to its height, shrinks
 * when closed and unmounts once shut, so a closed row costs nothing to render.
 * The height animation is `.tk-reveal` in styles/motion.css; pair the toggle
 * with `holdDisclosureAnchor` so the row clicked stays where it was.
 */
export function Reveal({ open, className, children }: {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open);
  }

  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(false), REVEAL_MS + 40);
    return () => clearTimeout(timer);
  }, [closing]);

  if (!open && !closing) return null;
  return (
    <div className={cn('tk-reveal', className)} data-open={open}>
      <div>{children}</div>
    </div>
  );
}
