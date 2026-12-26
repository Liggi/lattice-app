/** ⌘J and ⌘I on every page, in the composer too, and letters typed on Home. ⌘K belongs to Search itself. */
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCommandPalette } from '../components/CommandPalette/CommandPalette';
import { isCommand, KEYS, somethingIsOver, usePageParts } from './shortcuts';
import { conversationIn, useVisited } from './useWayBack';
import { visit } from './visits';

export function NavigationKeys(): null {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const palette = useCommandPalette();
  const { panel } = usePageParts();
  const [last] = useVisited();
  const here = conversationIn(pathname);
  useEffect(() => { if (here?.startsWith('conv-')) visit(here); }, [here]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const back = isCommand(event, KEYS.back);
      if (back || isCommand(event, KEYS.panel)) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || somethingIsOver()) return;
        if (back) {
          palette.close();
          if (last) void navigate(`/c/${last.conversationId}`);
          else palette.open();
        } else if (!palette.isOpen) panel?.toggle();
        return;
      }
      // Home has nothing to type into, so typing there starts a search.
      if (pathname !== '/' || palette.isOpen || somethingIsOver()) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || !/^[\p{L}\p{N}]$/u.test(event.key)) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea, select'))) return;
      event.preventDefault();
      palette.open({ typed: event.key });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [last, navigate, palette, panel, pathname]);
  return null;
}
