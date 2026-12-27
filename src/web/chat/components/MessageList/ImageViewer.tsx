import React, { type JSX, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Eye, EyeOff, MessageSquarePlus, X } from 'lucide-react';
import { parseJson } from '../../../../utils/json.js';
import { noteBoxFraction, type AgentImageNote } from '@/utils/gallery-block';
import { NoteMarks, NotesList, type Mark } from './NoteMarks';
import type { ImageBox } from '../../utils/annotations-format';
import { imagePath, useImageNotes } from './image-notes-context';
import { clampAxis, fitImage, PAD, type Point, type Size, type View } from './viewer-geometry';
import { Overview, ZoomBar, ZOOM_STEP } from './ViewerControls';
import {
  ANNOTATION_BUTTON_BASE,
  ANNOTATION_BUTTON_GHOST,
  ANNOTATION_BUTTON_PRIMARY,
  ANNOTATION_PANEL,
} from '../MessageAnnotations/annotation-styles';

const TAP_SLOP = 6;
/** The longest gap between the taps of a double tap, in ms. */
const DOUBLE_TAP = 300;
const SWIPE_MIN = 60;
/** The window width up to which the viewer is laid out for a phone. */
const PHONE_BELOW = 640;
/** A window this short is a phone on its side, where a whole screenshot would be too small to read. */
const SHORT_BELOW = 500;
/** From this window width the zoom controls and the caption both fit in the bar; with the Outputs viewer's extra buttons it takes more. */
const ZOOM_IN_BAR_FROM = { plain: 1000, withActions: 1280 };
/** A drawn box smaller than this on screen, in px, is taken as a slip. */
const MIN_BOX = 10;

export interface ViewerImage {
  src: string;
  alt: string;
  /** The agent's notes on it, from a ```lattice-gallery block. */
  notes?: AgentImageNote[];
  /** The pixel size the agent measured its boxes in. */
  size?: { w: number; h: number };
}

/** Whether notes show on the image; one switch for every image, kept across opens. */
const SHOWN_KEY = 'lattice-gallery-notes-shown';
function readShown(): boolean {
  try { return localStorage.getItem(SHOWN_KEY) !== 'false'; } catch { return true; }
}

function readItem(a: HTMLElement): ViewerImage {
  const item: ViewerImage = { src: a.getAttribute('href')!, alt: a.dataset.imageAlt ?? '' };
  if (a.dataset.agentNotes) {
    // Written by ViewableImage from notes parseGalleryBlock already checked.
    const { notes, size } = parseJson(a.dataset.agentNotes) as { notes: AgentImageNote[]; size?: { w: number; h: number } };
    item.notes = notes;
    if (size) item.size = size;
  }
  return item;
}

type Series = { items: ViewerImage[]; index: number; messageId?: string };

/** The images a tap pages through: every viewable image in the same message, in order. */
function seriesFor(anchor: HTMLElement): Series {
  const scope = anchor.closest<HTMLElement>('[data-message-id]');
  const messageId = scope?.dataset.messageId;
  const anchors = (scope ? [...scope.querySelectorAll<HTMLElement>('[data-viewable-image]')] : [anchor])
    .filter((a) => a.getAttribute('href'));
  const index = anchors.indexOf(anchor);
  const items = anchors.map(readItem);
  return index >= 0 ? { items, index, messageId } : { items: [readItem(anchor)], index: 0, messageId };
}

/**
 * A chat image that opens in the viewer when tapped, together with the other
 * images in its message. A modified click (Cmd/Ctrl/middle) still opens the
 * file in a new tab.
 */
// Global CSS draws links cyan and underlined; an image link, or an image that fails, should not look like one.
const PLAIN_LINK: React.CSSProperties = { textDecoration: 'none', color: 'inherit' };

export function ViewableImage({ src, alt, children, className, notes, size }: {
  src?: string;
  alt: string;
  children: React.ReactNode;
  className?: string;
  /** The agent's notes on the image, shown on it in the viewer. */
  notes?: AgentImageNote[];
  size?: { w: number; h: number };
}): JSX.Element {
  const [series, setSeries] = useState<Series | null>(null);
  const close = useCallback(() => setSeries(null), []);
  return (
    <>
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        style={PLAIN_LINK}
        data-viewable-image
        data-image-alt={alt}
        data-agent-notes={notes && notes.length > 0 ? JSON.stringify({ notes, ...(size ? { size } : {}) }) : undefined}
        onClick={(e) => {
          if (!src || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed && (e.currentTarget.contains(sel.anchorNode) || !sel.toString().trim())) {
            sel.removeAllRanges();
          }
          setSeries(seriesFor(e.currentTarget));
        }}
      >
        {children}
      </a>
      {series && <ImageViewer items={series.items} start={series.index} messageId={series.messageId} onClose={close} />}
    </>
  );
}

/**
 * Images opened over the whole window, one at a time: whole on a wide screen
 * (a long one at its full width, scrolled), and on a phone at a size to read,
 * with an overview to move around a wide one (viewer-geometry.ts). Zoomed with
 * the slider, by pinching, Ctrl-wheel or a double tap; moved by dragging or
 * scrolling. More than one image adds a position, a thumbnail strip, Previous
 * and Next, the arrow keys and a sideways swipe.
 * The app's viewport turns off browser pinch-zoom, so the zoom is done here.
 * Closes on the Close button, Escape, or a tap outside the image.
 *
 * Where notes can be sent, Add note turns a drag into a box with a note on
 * it, which rides on the next message (image-notes-context.tsx). A drawn box
 * opens again on a tap, to change or delete its note.
 */
export function ImageViewer({ items, start = 0, messageId, onClose, actions }: {
  items: ViewerImage[];
  start?: number;
  messageId?: string;
  onClose: () => void;
  /** More buttons for the bar, before Close, given the image on show (the Outputs viewer's way back to the reply). */
  actions?: (index: number) => React.ReactNode;
}): React.ReactPortal {
  const count = items.length;
  const [index, setIndex] = useState(() => Math.min(Math.max(0, start), count - 1));
  const item = items[index];
  const go = useCallback((step: number) => setIndex((i) => Math.min(count - 1, Math.max(0, i + step))), [count]);

  const stage = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState<Size | null>(null);
  const [{ w: windowW, h: windowH }, setWindowSize] = useState<Size>(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const phone = windowW < PHONE_BELOW;
  const small = phone || windowH < SHORT_BELOW;
  const [natural, setNatural] = useState<(Size & { src: string }) | null>(null);
  const fit = natural?.src === item.src && stageSize ? fitImage(natural, stageSize, { small, phone }) : null;
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const stageRef = useRef(stageSize);
  stageRef.current = stageSize;

  const clampView = useCallback((v: View): View => {
    const f = fitRef.current;
    const st = stageRef.current;
    if (!f || !st) return v;
    return { s: v.s, x: clampAxis(v.x, f.size.w * v.s, st.w), y: clampAxis(v.y, f.size.h * v.s, st.h) };
  }, []);

  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [swipe, setSwipeState] = useState(0);
  const swipeRef = useRef(0);
  const setSwipe = (dx: number) => { swipeRef.current = dx; setSwipeState(dx); };
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ view: View; mid: Point; dist: number; moved: boolean; onImage: boolean; axis: 'x' | 'y' | null } | null>(null);
  const lastTap = useRef(0);
  const openedAt = useRef(0);
  useEffect(() => { openedAt.current = Date.now(); }, []);
  /** The part of the image the zoom controls keep in the middle: the one last chosen, or what was there when they were first used. */
  const focus = useRef<Point | null>(null);

  const notesApi = useImageNotes();
  const canNote = !!notesApi && !!messageId;
  const [marking, setMarking] = useState(false);
  const [drawing, setDrawingState] = useState<{ from: Point; to: Point } | null>(null);
  const drawingRef = useRef(drawing);
  // Pointer events can arrive before a re-render, so the ref is the source of truth for a drag in progress.
  const setDrawing = (d: { from: Point; to: Point } | null) => { drawingRef.current = d; setDrawingState(d); };
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [shown, setShownState] = useState(readShown);
  const setShown = (v: boolean) => {
    setShownState(v);
    try { localStorage.setItem(SHOWN_KEY, String(v)); } catch { /* private mode: the switch still works for this open */ }
  };
  const [draft, setDraft] = useState<{ box: ImageBox; noteId?: string; text: string } | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const notesOn = (src: string) => (notesApi?.notes ?? []).filter((n) => n.messageId === messageId && n.image?.src === src);
  const boxes = notesOn(item.src);
  const hasNotes = (it: ViewerImage) => (it.notes?.length ?? 0) > 0 || notesOn(it.src).length > 0;
  const anyNotes = items.some(hasNotes);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape closes the viewer alone, not also the scene's conversation it was opened from.
      if (e.key === 'Escape') e.stopPropagation();
      if (draftRef.current) {
        if (e.key === 'Escape') setDraft(null);
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.target instanceof HTMLInputElement) return; // the zoom slider's own keys
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflow;
    };
  }, [onClose, go]);

  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => {
      const size = { w: el.clientWidth, h: el.clientHeight };
      setStageSize((was) => (was?.w === size.w && was.h === size.h ? was : size));
      setWindowSize((was) => (was.w === window.innerWidth && was.h === window.innerHeight ? was : { w: window.innerWidth, h: window.innerHeight }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
    // The overview takes its space from the stage, measured again before the image is first painted.
  }, [fit?.wide]);

  // Neighbours load ahead so paging is instant; a half-written note belongs to the image it was on.
  useEffect(() => {
    setDraft(null);
    setPinned(null);
    for (const i of [index - 1, index + 1]) {
      if (items[i]) new Image().src = items[i].src;
    }
  }, [index, items]);

  /** Puts a point of the image, as fractions of it, in the middle of the stage, as far as its edges allow. */
  const centredOn = useCallback((at: Point, s: number): View => {
    const f = fitRef.current!;
    const st = stageRef.current!;
    return clampView({ s, x: st.w / 2 - at.x * f.size.w * s, y: st.h / 2 - at.y * f.size.h * s });
  }, [clampView]);

  // An image opens from its top. When the stage changes size under it (the notes list arriving, a turned phone),
  // one that has been moved or zoomed keeps its size and what was in the middle.
  const placed = useRef<{ src: string; fit: Size; stage: Size; opened: View } | null>(null);
  const placeKey = fit && stageSize ? `${item.src}@${fit.size.w}x${fit.size.h}@${stageSize.w}x${stageSize.h}` : '';
  useLayoutEffect(() => {
    const f = fitRef.current;
    const st = stageRef.current;
    if (!placeKey || !f || !st) return;
    const was = placed.current;
    const v = viewRef.current;
    let next: View;
    if (was?.src === item.src && v !== was.opened) {
      const middle = { x: (was.stage.w / 2 - v.x) / (was.fit.w * v.s), y: (was.stage.h / 2 - v.y) / (was.fit.h * v.s) };
      next = centredOn(middle, v.s === 1 ? 1 : Math.min(f.max, Math.max(1, (v.s * was.fit.w) / f.size.w)));
      placed.current = { ...was, fit: f.size, stage: st };
    } else {
      focus.current = null;
      next = clampView({ s: f.open, x: (st.w - f.size.w * f.open) / 2, y: PAD });
      placed.current = { src: item.src, fit: f.size, stage: st, opened: next };
    }
    setView(next);
  }, [placeKey, item.src, clampView, centredOn]);

  const thumbs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    thumbs.current[index]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [index]);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** A stage point as a fraction of the image's width and height. */
  const toImage = (p: Point): Point => {
    const f = fitRef.current!;
    const v = viewRef.current;
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return { x: clamp((p.x - v.x) / (v.s * f.size.w)), y: clamp((p.y - v.y) / (v.s * f.size.h)) };
  };
  const boxOf = (a: Point, b: Point): ImageBox => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

  /** Scale to `s`, keeping the content under `from` (at view `v`) under `to`. */
  const zoomed = useCallback((v: View, s: number, from: Point, to: Point): View => {
    const next = Math.min(fitRef.current?.max ?? 1, Math.max(1, s));
    const k = next / v.s;
    return clampView({ s: next <= 1.01 ? 1 : next, x: to.x - k * (from.x - v.x), y: to.y - k * (from.y - v.y) });
  }, [clampView]);

  /** Whether the image runs past the stage's sides, and past its top or bottom. */
  const past = (v: View) => {
    const f = fitRef.current;
    const st = stageRef.current;
    if (!f || !st) return { x: false, y: false };
    return { x: f.size.w * v.s > st.w + 0.5, y: f.size.h * v.s > st.h + 0.5 };
  };
  const pans = (v: View) => past(v).x || past(v).y;

  /** The zoom controls: scales around what is in the middle, and stays on it from one press or drag to the next. */
  const scaleTo = (s: number) => {
    const f = fitRef.current;
    const st = stageRef.current;
    if (!f || !st) return;
    const v = viewRef.current;
    focus.current ??= { x: (st.w / 2 - v.x) / (f.size.w * v.s), y: (st.h / 2 - v.y) / (f.size.h * v.s) };
    const next = Math.min(f.max, Math.max(1, s));
    setView(centredOn(focus.current, next <= 1.01 ? 1 : next));
  };
  const fitWhole = () => {
    if (!fitRef.current) return;
    focus.current = null;
    setView(clampView({ s: 1, x: 0, y: PAD }));
  };

  const startGesture = (onImage: boolean) => {
    const pts = [...pointers.current.values()];
    const mid = pts.length > 1 ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } : pts[0];
    const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    gesture.current = { view: viewRef.current, mid, dist, moved: gesture.current?.moved ?? false, onImage, axis: null };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-image-note-editor]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 1) gesture.current = null;
    setSwipe(0);
    const target = e.target as HTMLElement;
    startGesture(gesture.current?.onImage ?? (target.tagName === 'IMG' || !!target.closest('[data-image-note-box]')));
    // A second finger turns a box being drawn into a pinch.
    if (pointers.current.size > 1) { setDrawing(null); return; }
    if (marking && fitRef.current && gesture.current?.onImage) {
      const at = toImage(local(e));
      setDrawing({ from: at, to: at });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, local(e));
    const g = gesture.current;
    const pts = [...pointers.current.values()];
    if (pts.length > 1) {
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      g.moved = true;
      focus.current = null;
      setSwipe(0);
      setView(zoomed(g.view, g.view.s * (dist / g.dist), g.mid, mid));
      return;
    }
    const dx = pts[0].x - g.mid.x;
    const dy = pts[0].y - g.mid.y;
    if (!g.moved && Math.hypot(dx, dy) > TAP_SLOP) {
      g.moved = true;
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (!g.moved) return;
    if (drawingRef.current) { setDrawing({ from: drawingRef.current.from, to: toImage(pts[0]) }); return; }
    if (count > 1 && !past(g.view).x && g.axis === 'x') setSwipe(dx);
    else if (pans(g.view)) {
      focus.current = null;
      setView(clampView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (pointers.current.size > 0) { startGesture(g?.onImage ?? false); return; }
    gesture.current = null;
    const drawn = drawingRef.current;
    if (drawn) {
      setDrawing(null);
      const box = boxOf(drawn.from, drawn.to);
      const f = fitRef.current;
      const s = viewRef.current.s;
      if (f && box.w * f.size.w * s >= MIN_BOX && box.h * f.size.h * s >= MIN_BOX) setDraft({ box, text: '' });
      return;
    }
    const swiped = swipeRef.current;
    if (swiped) {
      if (Math.abs(swiped) > SWIPE_MIN) go(swiped < 0 ? 1 : -1);
      setSwipe(0);
      return;
    }
    if (!g || g.moved) return;
    const tapped = (e.target as HTMLElement).closest<HTMLElement>('[data-image-note-box]')?.dataset.noteId;
    const opened = tapped ? boxes.find((n) => n.id === tapped) : undefined;
    if (opened?.image) { setDraft({ box: opened.image.box, noteId: opened.id, text: opened.note }); return; }
    if (tapped) { setPinned((p) => (p === tapped ? null : tapped)); return; }
    if (pinned) { setPinned(null); return; }
    const now = Date.now();
    if (g.onImage && now - lastTap.current < DOUBLE_TAP) {
      lastTap.current = 0;
      const f = fitRef.current;
      if (!f) return;
      // Closer on the first, back to how it opened on the next.
      const s = viewRef.current.s > f.open * 1.01 ? f.open : f.near;
      const at = local(e);
      // Where a screen is small, the part tapped comes to the middle of it; a mouse keeps it under the pointer.
      focus.current = small ? toImage(at) : null;
      setView((v) => (focus.current ? centredOn(focus.current, s) : zoomed(v, s, at, at)));
      return;
    }
    lastTap.current = now;
    // The second of two quick taps on a picture in the chat lands here, and is not one to close it.
    if (now - openedAt.current < DOUBLE_TAP) return;
    if (!g.onImage && viewRef.current.s <= (fitRef.current?.open ?? 1) && !draftRef.current) onClose();
  };

  // Scrolling moves the image; Ctrl or Cmd with the wheel, or a trackpad pinch, zooms it. Chrome sends a trackpad pinch
  // as a Ctrl-wheel and Safari as gesture events. They are listened for here because React's own wheel listener
  // cannot stop the browser from zooming the whole page as well.
  useEffect(() => {
    const el = stage.current!;
    const at = (e: MouseEvent): Point => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('[data-image-note-editor]')) return;
      e.preventDefault();
      focus.current = null;
      if (!e.ctrlKey && !e.metaKey) {
        setView((v) => clampView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
        return;
      }
      // Follows the fingers on a trackpad; one notch of a mouse wheel is no more than a press of Zoom in.
      const step = Math.min(ZOOM_STEP, Math.max(1 / ZOOM_STEP, Math.exp(-e.deltaY / 100)));
      const p = at(e);
      setView((v) => zoomed(v, v.s * step, p, p));
    };
    let pinch: { view: View; at: Point } | null = null;
    const onGesture = (event: Event) => {
      event.preventDefault();
      // On an iPhone the same pinch arrives as two pointers, which are followed already.
      if (pointers.current.size > 0) { pinch = null; return; }
      const e = event as MouseEvent & { scale: number };
      if (e.type === 'gesturestart') { pinch = { view: viewRef.current, at: at(e) }; focus.current = null; return; }
      if (pinch) setView(zoomed(pinch.view, pinch.view.s * e.scale, pinch.at, pinch.at));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGesture);
    el.addEventListener('gesturechange', onGesture);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGesture);
      el.removeEventListener('gesturechange', onGesture);
    };
  }, [clampView, zoomed]);

  /** Whether the image runs on past the top or bottom of the stage, shown as a fade on that edge. */
  const more = fit && stageSize && !fit.wide
    ? { up: view.y < 0, down: view.y + fit.size.h * view.s > stageSize.h }
    : { up: false, down: false };

  const saveDraft = () => {
    const d = draftRef.current;
    const text = d?.text.trim();
    if (!d || !text || !notesApi || !messageId) return;
    if (d.noteId) notesApi.update(d.noteId, text);
    else {
      const path = imagePath(item.src);
      const label = item.alt || path?.split('/').pop() || 'image';
      notesApi.add({ messageId, src: item.src, path, label, box: d.box, note: text });
    }
    setDraft(null);
  };
  const deleteDraft = () => {
    if (draft?.noteId) notesApi?.remove(draft.noteId);
    setDraft(null);
  };

  /** Where a box sits in the stage, in px. */
  const onStage = (b: ImageBox) => fit && {
    left: view.x + b.x * fit.size.w * view.s,
    top: view.y + b.y * fit.size.h * view.s,
    right: view.x + (b.x + b.w) * fit.size.w * view.s,
    bottom: view.y + (b.y + b.h) * fit.size.h * view.s,
  };
  const EDITOR_W = 300;
  const EDITOR_H = 150;
  const editorAt = (() => {
    const r = draft && onStage(draft.box);
    if (!r || !stageSize || phone) return null;
    const below = r.bottom + 8 + EDITOR_H <= stageSize.h - PAD;
    return {
      left: Math.min(Math.max(PAD, r.left), stageSize.w - EDITOR_W - PAD),
      top: below ? r.bottom + 8 : Math.max(PAD, r.top - 8 - EDITOR_H),
    };
  })();
  /** The agent's notes on this image with a box that lands on it; the rest are about the whole image. */
  const agentMarks = (item.notes ?? []).map((n, i) => {
    const box = n.box && natural?.src === item.src ? noteBoxFraction(n.box, natural, item.size) : null;
    return { key: `agent-${i}`, text: n.text, box };
  });
  const wholeImageNotes = agentMarks.filter((m) => !m.box && natural?.src === item.src);
  const lit = pinned ?? hovered;
  const marks: Mark[] = !fit || !shown ? [] : [
    ...agentMarks.filter((m) => m.box).map((m) => ({
      key: m.key, kind: 'agent' as const, text: m.text, rect: onStage(m.box!)!, active: lit === m.key,
    })),
    ...boxes.map((n) => ({
      key: n.id, kind: 'you' as const, text: n.note, rect: onStage(n.image!.box)!, active: draft?.noteId === n.id || lit === n.id,
    })),
  ];
  /** Notes listed beside the image (under it on a phone): the whole-image ones first, then by position. */
  const listNotes = !shown ? [] : [
    ...wholeImageNotes.map((m) => ({ key: m.key, kind: 'agent' as const, text: m.text, whole: true })),
    ...[...marks].sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)
      .map((m) => ({ key: m.key, kind: m.kind, text: m.text, whole: false })),
  ];
  const pick = (key: string) => {
    const mine = boxes.find((n) => n.id === key);
    if (mine?.image && canNote) { setDraft({ box: mine.image.box, noteId: mine.id, text: mine.note }); return; }
    setPinned((p) => (p === key ? null : key));
    // A picked note's box comes into view when it is off the stage, as on a long page or an enlarged image.
    const r = marks.find((m) => m.key === key)?.rect;
    if (r && stageSize && (r.top < 0 || r.bottom > stageSize.h || r.left < 0 || r.right > stageSize.w)) {
      focus.current = toImage({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
      setView(centredOn(focus.current, view.s));
    }
  };
  // A tapped box brings its entry into view in the list.
  useEffect(() => {
    if (pinned) document.querySelector(`[data-note-entry="${pinned}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [pinned]);
  const shownBox = drawing ? boxOf(drawing.from, drawing.to) : draft && !draft.noteId ? draft.box : null;

  const navButton = 'grid h-11 w-11 shrink-0 place-items-center rounded-full text-fg hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent';

  const zoomInBar = windowW >= (actions ? ZOOM_IN_BAR_FROM.withActions : ZOOM_IN_BAR_FROM.plain);
  // A phone has no height to spare, so with two images Previous and Next join the zoom controls and there is no strip.
  const pagingInZoom = phone && count === 2;
  const zoomBar = (
    <ZoomBar scale={view.s} max={fit?.max ?? 1} onScale={scaleTo} onFit={fitWhole} paging={pagingInZoom ? { index, count, go } : undefined} />
  );

  return createPortal(
    <div
      data-image-viewer
      role="dialog"
      aria-modal="true"
      aria-label={item.alt || 'Image'}
      className="fixed inset-0 z-[100] flex flex-col"
      style={{ background: '#000' }}
    >
      {/* With extra actions a phone has no room for the caption beside the buttons, so it takes a row of its own under them. */}
      <div data-image-viewer-bar className={`flex items-start gap-3 px-2 pt-[var(--app-safe-area-top)] ${actions ? 'max-sm:flex-wrap max-sm:justify-end max-sm:gap-x-1 max-sm:gap-y-0' : ''}`}>
        {actions && <span aria-hidden className="hidden h-0 basis-full max-sm:order-1 max-sm:block" />}
        {count > 1 && (
          <span data-image-viewer-position className={`shrink-0 pl-2 pt-[13px] font-mono text-[13px] tabular-nums text-fg-2 ${actions ? 'max-sm:order-2 max-sm:pt-[3px]' : ''}`}>
            {index + 1} of {count}
          </span>
        )}
        <p data-image-viewer-caption className={`min-w-0 flex-1 text-balance py-[11px] text-[14px] font-medium sm:text-[15px] leading-snug text-fg ${count > 1 ? '' : 'pl-2'} ${actions ? 'max-sm:order-2 max-sm:pt-0 max-sm:pl-2' : ''}`}>
          {item.alt}
        </p>
        {zoomInBar && zoomBar}
        {/* As wide as the caption's side, which keeps the zoom controls in the middle. On a phone the buttons are the bar's own. */}
        <div className="contents sm:flex sm:flex-1 sm:basis-0 sm:items-start sm:justify-end sm:gap-3 sm:whitespace-nowrap">
          {anyNotes && (
            <button
              type="button"
              data-image-viewer-notes-toggle
              aria-pressed={shown}
              aria-label={shown ? 'Hide notes' : 'Show notes'}
              title={shown ? 'Hide notes' : 'Show notes'}
              onClick={() => { setShown(!shown); setPinned(null); if (shown) { setMarking(false); setDraft(null); } }}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[15px] font-medium text-fg hover:bg-white/10"
            >
              {shown ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
              <span className="hidden sm:inline">{shown ? 'Hide notes' : 'Show notes'}</span>
            </button>
          )}
          {canNote && (
            <button
              type="button"
              data-image-viewer-mark
              aria-pressed={marking}
              aria-label="Add note"
              onClick={() => { setMarking((m) => !m); setDraft(null); setShown(true); }}
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[15px] font-medium hover:bg-white/10 ${marking ? 'bg-white/10 text-accent' : 'text-fg'}`}
            >
              <MessageSquarePlus size={18} aria-hidden />
              <span className="hidden sm:inline">Add note</span>
            </button>
          )}
          {actions?.(index)}
          <button
            type="button"
            data-image-viewer-close
            aria-label="Close"
            onClick={onClose}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-[15px] font-medium text-fg hover:bg-white/10"
          >
            <X size={18} aria-hidden />
            <span className="hidden sm:inline">Close</span>
          </button>
        </div>
      </div>
      {/* The stage, and on a wide screen the notes beside it. */}
      <div className="flex min-h-0 flex-1">
        <div
          ref={stage}
          data-image-viewer-stage
          className="relative min-w-0 flex-1 overflow-hidden"
          style={{ touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div
            className="absolute left-0 top-0"
            style={{
              // Sized rather than scaled, so enlarged text is drawn sharp.
              width: fit ? fit.size.w * view.s : undefined,
              height: fit ? fit.size.h * view.s : undefined,
              visibility: fit ? 'visible' : 'hidden',
              transform: `translate(${view.x + swipe}px, ${view.y}px)`,
              cursor: marking ? 'crosshair' : pans(view) ? 'grab' : 'zoom-in',
            }}
          >
            <img
              key={item.src}
              data-shown
              src={item.src}
              alt={item.alt}
              draggable={false}
              onLoad={(e) => setNatural({ src: item.src, w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
              className="block h-full w-full max-w-none select-none"
            />
          </div>
          {stageSize && (
            <NoteMarks marks={marks} narrow={phone} offsetX={swipe} onHover={setHovered} />
          )}
          {fit && shownBox && (() => {
            const r = onStage(shownBox)!;
            return (
              <div
                aria-hidden
                className="pointer-events-none absolute rounded-[3px] border-2 border-dashed border-accent bg-accent/10"
                style={{ left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top }}
              />
            );
          })()}
          {marking && !draft && !drawing && (
            <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
              <span className="rounded-md bg-surface/90 px-3 py-1.5 text-[13px] text-fg-2">Drag over the part you mean</span>
            </div>
          )}
          {draft && (
            <form
              data-image-note-editor
              onSubmit={(e) => { e.preventDefault(); saveDraft(); }}
              className={`absolute z-10 flex flex-col ${ANNOTATION_PANEL} ${phone ? 'inset-x-2 bottom-2' : ''}`}
              style={editorAt ? { left: editorAt.left, top: editorAt.top, width: EDITOR_W } : undefined}
            >
              <textarea
                autoFocus
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveDraft(); } }}
                placeholder="What about this part?"
                rows={3}
                className="w-full resize-none bg-transparent px-3 pt-2.5 text-[14px] leading-snug text-fg outline-none placeholder:text-fg-3"
              />
              <div className="flex items-center gap-1 px-1.5 pb-1">
                {draft.noteId && (
                  <button type="button" onClick={deleteDraft} className={`${ANNOTATION_BUTTON_BASE} ${ANNOTATION_BUTTON_GHOST} px-2.5`}>Delete</button>
                )}
                <span className="flex-1" />
                <button type="button" onClick={() => setDraft(null)} className={`${ANNOTATION_BUTTON_BASE} ${ANNOTATION_BUTTON_GHOST} px-2.5`}>Cancel</button>
                <button type="submit" disabled={!draft.text.trim()} className={`${ANNOTATION_BUTTON_BASE} ${ANNOTATION_BUTTON_PRIMARY} px-2.5`}>
                  {draft.noteId ? 'Save' : 'Add note'}
                </button>
              </div>
            </form>
          )}
          {more.up && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-black/70 to-transparent" />}
          {more.down && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/70 to-transparent" />}
        </div>
        {!phone && listNotes.length > 0 && (
          <NotesList notes={listNotes} narrow={false} activeKey={lit} onHover={setHovered} onPick={pick} />
        )}
      </div>
      {phone && listNotes.length > 0 && (
        <NotesList notes={listNotes} narrow activeKey={lit} onHover={setHovered} onPick={pick} />
      )}
      {fit?.wide && stageSize && (
        <Overview src={item.src} image={fit.size} view={view} stage={stageSize} onMove={(to) => { focus.current = to; setView(centredOn(to, view.s)); }} />
      )}
      {!zoomInBar && <div className={`pt-1 ${count > 1 && !pagingInZoom ? '' : 'pb-[max(0.5rem,env(safe-area-inset-bottom))]'}`}>{zoomBar}</div>}
      {count > 1 && !pagingInZoom && (
        <div data-image-viewer-strip className="flex justify-center px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-2">
          <div className="flex min-w-0 max-w-full items-center gap-1 sm:gap-2">
            <button type="button" aria-label="Previous image" data-image-viewer-prev className={navButton} disabled={index === 0} onClick={() => go(-1)}>
              <ChevronLeft size={22} aria-hidden />
            </button>
            <div className="min-w-0 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
              <div className="flex w-max gap-1.5 p-1 sm:gap-2">
                {items.map((it, i) => (
                  <button
                    key={`${i}-${it.src}`}
                    ref={(el) => { thumbs.current[i] = el; }}
                    type="button"
                    aria-label={it.alt ? `Image ${i + 1}: ${it.alt}` : `Image ${i + 1}`}
                    aria-current={i === index || undefined}
                    data-image-viewer-thumb
                    onClick={() => setIndex(i)}
                    className={`group relative h-10 w-[50px] shrink-0 overflow-hidden rounded-[5px] sm:h-14 sm:w-[84px]`}
                  >
                    <img src={it.src} alt="" draggable={false} loading="lazy" className={`h-full w-full object-cover object-top transition-opacity ${i === index ? 'opacity-100' : 'opacity-35 group-hover:opacity-70'}`} />
                    {hasNotes(it) && <span aria-label="Has notes" className="absolute bottom-1 right-1 h-2 w-2 rounded-full bg-white ring-1 ring-black/60" />}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" aria-label="Next image" data-image-viewer-next className={navButton} disabled={index === count - 1} onClick={() => go(1)}>
              <ChevronRight size={22} aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
