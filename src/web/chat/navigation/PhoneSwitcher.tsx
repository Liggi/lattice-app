/** On a phone: a button in the reply box's lower left corner, and the conversations it switches between. */
import { type JSX, type MouseEvent, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Archive, ArrowLeftRight, Pencil, Search, X } from 'lucide-react';
import { conversationTitle } from '../components/CommandPalette/command-palette-search';
import { SessionStateIcon } from '../components/shared/session-state-icon/SessionStateIcon';
import { workerGlyph } from '../components/shared/session-state-icon/worker-glyph';
import { useConversations } from '../contexts/ConversationsContext';
import { useArchivedSidebarSessions } from '../hooks/useArchivedSidebarSessions';
import { useVisualViewport } from '../hooks/useVisualViewport';
import type { UnifiedConversationSummary as Conversation } from '../types';
import { computeKeyboardInset } from '../utils/annotation-viewport';
import { deriveSessionActivity } from '../utils/session-activity';
import { spendEnter } from './shortcuts';
import { foundChoices, recentChoices } from './switch-choices';
import { useVisited } from './useWayBack';
import { hasDraft } from './visits';
import './phone-switcher.css';

// Below 640px the header has no way back of its own.
const PHONE = '(max-width: 639px) and (pointer: coarse)';

/** The second half of a double tap (500 ms, as in `spendEnter`), which would land on whatever the first one uncovered. */
export function spendTap({ clientX, clientY, detail }: MouseEvent): void {
  if (detail === 0) { spendEnter(); return; }
  const kinds = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const;
  const stop = (event: globalThis.MouseEvent): void => {
    // Half a 44px button: the same finger in the same place. A tap anywhere else is meant, and ends the pair.
    if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > 22) { done(); return; }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const done = (): void => { for (const kind of kinds) window.removeEventListener(kind, stop, true); };
  for (const kind of kinds) window.addEventListener(kind, stop, true);
  // From when what it uncovered is on the screen: a page that is busy drawing that takes the second tap late.
  requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(done, 470)));
}

function Row({ item, previous, onChoose }: { item: Conversation; previous: boolean; onChoose: (event: MouseEvent) => void }): JSX.Element {
  const { conversations } = useConversations();
  const note = hasDraft(item.conversationId) ? <span className="phone-note"><Pencil size={13} aria-hidden />Draft</span>
    : item.archived ? <span className="phone-note">Archived</span>
    : item.awaitingAnswer ? <span className="phone-note phone-ask">Awaiting your decision</span>
    : item.failure ? <span className="phone-note phone-failed">Failed</span>
    : null;
  return (
    <button type="button" className="phone-row" data-conversation={item.conversationId} data-previous={previous || undefined} onClick={onChoose}>
      {item.archived ? <Archive size={18} aria-hidden /> : (
        <SessionStateIcon
          size={20} state={deriveSessionActivity(item, conversations, false)} variant={item.coordinator ? 'project' : 'session'}
          glyph={workerGlyph({ provider: item.latestProvider, model: item.model })}
        />
      )}
      <span className="phone-name">{conversationTitle(item)}</span>
      {note}
      {previous && <span className="phone-note phone-back"><ArrowLeftRight size={16} aria-hidden />Back</span>}
    </button>
  );
}

function Picker({ here, overScene, onChoose, onClose }: { here: string; overScene: boolean; onChoose: (item: Conversation) => void; onClose: () => void }): JSX.Element {
  const { conversations } = useConversations();
  const visited = useVisited();
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const { archivedSessions, isLoading } = useArchivedSidebarSessions({ enabled: searching });
  // The order it opened with, so that a row doesn't move from under the thumb while a session gets on with its work.
  const recent = recentChoices(visited, conversations, here);
  const [order] = useState(() => new Map(recent.map((item, n) => [item.conversationId, n])));
  const place = (item: Conversation): number => order.get(item.conversationId) ?? order.size;
  const rows = searching ? foundChoices(query, visited, conversations, archivedSessions, here) : recent.sort((a, b) => place(a) - place(b));

  const viewport = useVisualViewport();
  const keyboard = computeKeyboardInset(viewport.layoutHeight, viewport);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    // Not the field, which would bring the keyboard up over the recent ones.
    dialog.focus({ preventScroll: true });
    return () => { dialog.close(); };
  }, []);
  // Four whole rows, however many lines their names take.
  useLayoutEffect(() => {
    const list = listRef.current!;
    const first = [...list.children].slice(0, 4);
    const measure = (): void => { list.style.maxHeight = `${Math.ceil(first.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0))}px`; };
    measure();
    const observer = new ResizeObserver(measure);
    for (const row of first) observer.observe(row);
    return () => { observer.disconnect(); };
  }, [query, rows.length]);

  const choose = (item: Conversation) => (event: MouseEvent): void => { spendTap(event); onChoose(item); };
  const close = (event: MouseEvent): void => { spendTap(event); onClose(); };
  return createPortal(
    <dialog
      ref={dialogRef} className="phone-picker" aria-modal="true" aria-label="Switch sessions" data-over-scene={overScene || undefined}
      style={{ bottom: keyboard > 0 ? keyboard + 8 : undefined, maxHeight: viewport.height - 104 }}
      onCancel={onClose} onClick={(event) => { if (event.target === event.currentTarget) close(event); }}
    >
      <div className="phone-sheet">
        <h2>{searching ? 'Search results' : 'Recent'}</h2>
        {/* Drawn from the bottom up, so the first is nearest the thumb. */}
        <div className="phone-choices" key={query} ref={listRef}>
          {rows.map((item) => (
            <Row key={item.conversationId} item={item} previous={!searching && item.conversationId === visited[0]?.conversationId} onChoose={choose(item)} />
          ))}
          {rows.length === 0 && <span className="phone-none">{!searching ? 'No other projects or sessions' : isLoading ? 'Searching…' : 'No matching projects or sessions'}</span>}
        </div>
        <div className="phone-search">
          <label>
            <Search size={18} aria-hidden />
            <input
              type="search" aria-label="Find a project or session" placeholder="Find a project or session" enterKeyHint="go"
              autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
              value={query} onChange={(event) => { setQuery(event.currentTarget.value); }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (event.repeat || !searching || !rows[0]) return;
                spendEnter();
                onChoose(rows[0]);
              }}
            />
          </label>
          <button type="button" aria-label="Close switcher" onClick={close}><X size={20} aria-hidden /></button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

/** Scrolls a draft that lost rows to the keyboard, so the caret is still in sight. */
function revealCaret(footer: HTMLElement): void {
  const scroller = footer.querySelector<HTMLElement>('.cm-scroller:focus-within');
  const selection = window.getSelection();
  if (!scroller || !selection?.isCollapsed || !selection.rangeCount || !scroller.contains(selection.focusNode)) return;
  const range = selection.getRangeAt(0);
  let caret = range.getBoundingClientRect();
  // WebKit gives a caret after the last character no box; that character has one.
  if (!caret.height && range.endOffset > 0) {
    const before = range.endContainer.childNodes[range.endOffset - 1];
    if (!before) return;
    const last = document.createRange();
    last.selectNodeContents(before);
    caret = last.getBoundingClientRect();
  }
  const { bottom } = scroller.getBoundingClientRect();
  if (caret.bottom > bottom) scroller.scrollTop += Math.ceil(caret.bottom - bottom) + 6;
}

function Switcher({ here }: { here: string }): JSX.Element {
  const navigate = useNavigate();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ overScene: boolean } | null>(null);

  // While you type a reply, the whole reply box stays above the keyboard, this button with it (phone-switcher.css).
  const { layoutHeight, ...visible } = useVisualViewport();
  const keyboard = computeKeyboardInset(layoutHeight, visible);
  useLayoutEffect(() => {
    const footer = buttonRef.current!.closest<HTMLElement>('.lattice-chat-footer')!;
    // Or on the letter over it, which moves up with the picture.
    if (!footer.contains(document.activeElement) && !document.activeElement?.closest('.letter-reply')) return;
    const below = layoutHeight - document.getElementById('root')!.getBoundingClientRect().bottom;
    if (keyboard <= below) return;
    const { top } = footer.closest('.lattice-chat-column')!.getBoundingClientRect();
    footer.style.setProperty('--switch-keyboard', `${Math.round(keyboard - below + 8)}px`);
    footer.style.setProperty('--switch-room', `${Math.floor(layoutHeight - keyboard - top - 8)}px`);
    const frame = requestAnimationFrame(() => { revealCaret(footer); });
    return () => {
      cancelAnimationFrame(frame);
      footer.style.removeProperty('--switch-keyboard');
      footer.style.removeProperty('--switch-room');
    };
  }, [keyboard, layoutHeight, visible.width]);

  return (
    <>
      <button
        type="button" ref={buttonRef} className="phone-switch" aria-label="Switch sessions" aria-haspopup="dialog" aria-expanded={open !== null}
        onClick={(event) => {
          spendTap(event);
          // Puts the keyboard away.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          setOpen({ overScene: event.currentTarget.closest('.lattice-chat-column')?.querySelector('.scene') != null });
        }}
      >
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="2" y="7.5" width="14.5" height="14" rx="3.3" />
          <path d="M7.5 4.1Q8.25 2.5 10.6 2.5h7.9q3.5 0 3.5 3.5v7.25q0 2.5-1.8 3.1" />
        </svg>
      </button>
      {open && (
        <Picker
          here={here} overScene={open.overScene} onClose={() => { setOpen(null); }}
          onChoose={(item) => { setOpen(null); void navigate(`/c/${encodeURIComponent(item.conversationId)}`); }}
        />
      )}
    </>
  );
}

export function PhoneSwitcher({ conversationId }: { conversationId: string }): JSX.Element | null {
  const [media] = useState(() => window.matchMedia(PHONE));
  const [phone, setPhone] = useState(media.matches);
  useLayoutEffect(() => {
    const change = (): void => { setPhone(media.matches); };
    media.addEventListener('change', change);
    return () => { media.removeEventListener('change', change); };
  }, [media]);
  return phone ? <Switcher here={conversationId} /> : null;
}
