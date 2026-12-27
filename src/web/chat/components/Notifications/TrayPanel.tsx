/** The surface both trays share: a panel beside the sidebar on a desktop, a sheet over the page on a phone. */

import { type JSX, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, X } from 'lucide-react';
import { useEscape, useSheet } from '@liggi/agent-ui-toolkit';
import { ErrorBoundary } from '../ErrorBoundary';
import './notifications.css';

const PHONE = '(max-width: 767px)';

interface TrayPanelProps {
  title: string;
  onClose: () => void;
  /** Takes the title's place with a way back. */
  onBack?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

export function TrayPanel(props: TrayPanelProps): JSX.Element {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const onChange = (): void => setPhone(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return createPortal(phone ? <Sheet {...props} /> : <Beside {...props} />, document.body);
}

/** Beside the sidebar, or where it would be when it is shut. */
function placeBeside(): { left: number; top: number } {
  const rail = document.querySelector('.nav-join-rail')?.getBoundingClientRect();
  if (rail && rail.width > 0) return { left: rail.right + 8, top: rail.top + 9 };
  const page = document.querySelector('main')?.getBoundingClientRect();
  return { left: (page?.left ?? 0) + 12, top: (page?.top ?? 0) + 60 };
}

function Beside({ onClose, ...props }: TrayPanelProps): JSX.Element {
  const panel = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState(placeBeside);
  useLayoutEffect(() => {
    const onResize = (): void => setPlace(placeBeside());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  useEscape(props.onBack ?? onClose);
  return (
    <div className="tray-root">
      <div className="tray-shade" onClick={onClose} data-testid="tray-shade" />
      <section ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={props.title} className="tray" style={{ ...place, maxHeight: `calc(100dvh - ${place.top + 30}px)` }}>
        <Contents {...props} onClose={onClose} />
      </section>
    </div>
  );
}

function Sheet({ onClose, ...props }: TrayPanelProps): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLElement | null>(null);
  const handle = useRef<HTMLDivElement | null>(null);
  const { close } = useSheet({ root, sheet, handle, onClose });
  useEffect(() => sheet.current?.focus({ preventScroll: true }), []);
  useEscape(props.onBack ?? close);
  return (
    <div ref={root} className="tray-root tac-sheet-root">
      <div className="tray-shade tac-sheet-backdrop" onClick={close} data-testid="tray-shade" />
      <section ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label={props.title} className="tray tray-sheet tac-sheet tac-sheet-fill">
        <Contents {...props} onClose={close} handle={handle} />
      </section>
    </div>
  );
}

function Contents({ title, onClose, onBack, footer, children, handle }: TrayPanelProps & { handle?: React.RefObject<HTMLDivElement | null> }): JSX.Element {
  return (
    <>
      <header ref={handle} className={handle ? 'tac-sheet-handle' : undefined}>
        {onBack
          ? <button type="button" className="tray-back" onClick={onBack}><ChevronLeft size={17} aria-hidden />{title}</button>
          : <h2>{title}</h2>}
        <button type="button" className="tray-close" aria-label="Close" onClick={onClose}><X size={18} aria-hidden /></button>
      </header>
      <div className="tray-scroll"><ErrorBoundary name={title} inline>{children}</ErrorBoundary></div>
      {footer && <footer>{footer}</footer>}
    </>
  );
}
