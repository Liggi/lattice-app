import { type JSX, useEffect, useLayoutEffect, useRef } from 'react';
import type { Place } from './art/types';
import { hang } from './painter';
import type { HomeState, SceneEnv, SceneName } from './scene';
import { useSky } from './sky';

interface LandscapeCanvasProps {
  scene: SceneName;
  className?: string;
  home?: HomeState;
  /** The artwork under the pointer belongs to this place, or to none. */
  onAim?: (place: Place | null) => void;
  /** Someone pressed the artwork of this place. */
  onPick?: (place: Place) => void;
  /** The browser can't draw the picture. */
  onTrouble?: () => void;
  /** Given while this one waits beneath another: it has its picture now, and can take the other's place. */
  onReady?: () => void;
}

/**
 * One landscape, filling the element's own size. It is a picture only, so it is
 * hidden from assistive technology and takes the pointer only when something
 * listens. It rests while the page is hidden or the picture is scrolled away,
 * and its canvas outlives this element, so the next visit opens on the picture.
 */
export function LandscapeCanvas({ scene, className = '', home, onAim, onPick, onTrouble, onReady }: LandscapeCanvasProps): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const hanging = useRef<ReturnType<typeof hang>>(null);
  const { time, rise, set, weather, still } = useSky();
  const env = useRef<Omit<SceneEnv, 'width' | 'height' | 'dpr'>>({ time, rise, set, weather, still, home });
  const heard = useRef({ onAim, onPick, onTrouble, onReady });
  useEffect(() => { heard.current = { onAim, onPick, onTrouble, onReady }; });
  const send = useRef(() => {});

  // Before the browser paints, so that the first frame of the page already has the picture in it.
  useLayoutEffect(() => {
    const box = host.current!;
    const it = hang(scene, (message) => {
      if (message.type === 'aimed') heard.current.onAim?.(message.place);
      else if (message.type === 'picked') { if (message.place) heard.current.onPick?.(message.place); }
      else if (message.type === 'failed') heard.current.onTrouble?.();
      // The picture reaches the page a frame after the painter has finished it.
      else requestAnimationFrame(() => requestAnimationFrame(() => { if (hanging.current === it) heard.current.onReady?.(); }));
    });
    hanging.current = it;
    if (!it) {
      heard.current.onTrouble?.();
      return;
    }
    // Nobody would see it fade in beneath another.
    it.canvas.style.transition = heard.current.onReady ? 'none' : '';
    box.append(it.canvas);
    let size = { width: 0, height: 0, dpr: 1 };
    let seen = true;
    const update = (): void => { if (size.width) it.update({ ...env.current, ...size }, seen && !document.hidden); };
    send.current = update;
    const measured = new ResizeObserver(() => {
      size = { width: box.clientWidth, height: box.clientHeight, dpr: window.devicePixelRatio || 1 };
      update();
    });
    const inView = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      update();
    });
    measured.observe(box);
    inView.observe(box);
    document.addEventListener('visibilitychange', update);
    return () => {
      measured.disconnect();
      inView.disconnect();
      document.removeEventListener('visibilitychange', update);
      send.current = () => {};
      hanging.current = null;
      it.canvas.remove();
      it.leave();
    };
  }, [scene]);

  useEffect(() => {
    env.current = { time, rise, set, weather, still, home };
    send.current();
  }, [time, rise, set, weather, still, home]);

  const within = (event: React.MouseEvent): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const listening = Boolean(onAim ?? onPick);
  return (
    <div
      ref={host}
      aria-hidden="true"
      className={`${listening ? '' : 'pointer-events-none'} ${className}`}
      onPointerMove={onAim && ((event) => { if (event.pointerType !== 'touch') hanging.current?.point(within(event)); })}
      onPointerLeave={onAim && (() => hanging.current?.point(null))}
      onClick={onPick && ((event) => hanging.current?.pick(within(event)))}
    />
  );
}
