/**
 * Home: the landscape as a way in. Each place is a page of Lattice (the summit
 * is Today, the lakeside town Projects, the camp Sessions, the boats the
 * Priority inbox, the works Jobs), and how much of it there is follows how much
 * is there. The totals are drawn, and said to assistive technology, but never
 * written on the picture. The controls in the corner swap it for a landscape on
 * the Moon, which has artwork of its own for the same five places.
 *
 * Nothing here starts work. The labels are links to the pages the sidebar
 * opens, pressing a place's artwork does the same, and the last train ends at
 * the camp with a link to Sessions.
 */
import { OpenerIcon } from '../Notifications/NotificationsProvider';
import { type CSSProperties, type JSX, type MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronRight, PanelLeft, Search } from 'lucide-react';
import { pluginPagePath, usePlugins } from '../../plugins/PluginsContext';
import { LandscapeCanvas } from '../Landscape/LandscapeCanvas';
import type { Counted, Place, Totals } from '../Landscape/art/types';
import { chooseHomeScene, useHomeScene } from '../Landscape/home-scene';
import { prepare } from '../Landscape/painter';
import { RIDE, sharedNow, type HomeScene, type HomeState } from '../Landscape/scene';
import { stopPlaying, useSky } from '../Landscape/sky';
import { useCommandPalette } from '../CommandPalette/CommandPalette';
import { BackTo } from '../../navigation/WayAround';
import { layOutLabels, type LabelSpot } from './label-layout';
import { nameOf, PLACES } from './places';
import { SceneControls } from './SceneControls';
import { useActivity } from './useActivity';
import './home.css';

const SESSIONS = '/new?mode=bypassPermissions';
/** Today is the commitments plugin's own page, so it is on the map only where that is installed. */
const TODAY = pluginPagePath('commitments');
const TO: Record<Place, string> = { today: TODAY, projects: '/new?coordinator=1&mode=bypassPermissions', sessions: SESSIONS, inbox: '/inbox', jobs: '/running' };
/** The menu button's corner, which no waiting name may cover. */
const MENU = { left: 0, top: 0, right: 60, bottom: 60 };
const SEARCH = { width: 122, top: 0, bottom: 60 };

/** What a label says to a screen reader: its name, and its total once that is known. */
function spoken(place: Place, totals: Totals, lost: Counted[]): string {
  if (place === 'today') return nameOf(place);
  if (lost.includes(place)) return `${nameOf(place)}, total unavailable`;
  return totals[place] === null ? nameOf(place) : `${nameOf(place)}, ${totals[place]}`;
}

/** The last train: not yet asked for, on its way, or in, with someone new by the fire. */
type Ride = 'waiting' | 'running' | 'arrived';

function useLastTrain(still: boolean): { ride: Ride; departed: number | null; press: () => void } {
  const [departed, setDeparted] = useState<number | null>(null);
  const [ride, setRide] = useState<Ride>('waiting');
  useEffect(() => {
    if (ride !== 'running') return;
    const end = (event: KeyboardEvent): void => { if (event.key === 'Escape') { setRide('waiting'); setDeparted(null); } };
    const timer = setTimeout(() => setRide('arrived'), RIDE * 1000);
    window.addEventListener('keydown', end);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', end); };
  }, [ride, departed]);
  const press = (): void => {
    if (ride === 'running') { setRide('waiting'); setDeparted(null); return; }
    stopPlaying();
    // With less motion asked for, the train is simply in, and its passenger by the fire.
    setDeparted(sharedNow() - (still ? RIDE * 1000 : 0));
    setRide(still ? 'arrived' : 'running');
  };
  return { ride, departed, press };
}

export function HomePage({ sidebarOpen, onToggleSidebar }: { sidebarOpen: boolean; onToggleSidebar: () => void }): JSX.Element {
  const navigate = useNavigate();
  const { pages } = usePlugins();
  const palette = useCommandPalette();
  /** Projects and Sessions list what there is, over the landscape. New is one of the things in the list. */
  const lists = (place: Place): boolean => {
    if (place !== 'projects' && place !== 'sessions') return false;
    palette.open({ scope: place === 'projects' ? 'project' : 'session' });
    return true;
  };
  const { totals, lost, ready, retry } = useActivity();
  const sky = useSky();
  const { still } = sky;
  const { ride, departed, press } = useLastTrain(still);
  const riding = ride === 'running';
  const hasToday = pages.has(TODAY);
  const chosen = useHomeScene();
  /** The landscape on the page. After a switch it stays, names and all, until the other has its picture. */
  const [scene, setScene] = useState(chosen);
  const places = useMemo(() => PLACES[scene].filter(({ place }) => place !== 'today' || hasToday), [hasToday, scene]);

  const [aimed, setAimed] = useState<Place | null>(null);
  const [hovered, setHovered] = useState<Place | null>(null);
  const [focused, setFocused] = useState<Place | null>(null);
  const [troubled, setTroubled] = useState(false);
  const lit = useMemo(() => {
    const open = new Set(places.map(({ place }) => place));
    return riding ? [] : [...new Set([aimed, hovered, focused])].filter((place): place is Place => place !== null && open.has(place));
  }, [aimed, focused, hovered, places, riding]);
  const home = useMemo<HomeState | undefined>(() => (ready ? { totals, departed, lit } : undefined), [departed, lit, ready, totals]);

  const pan = useRef<HTMLDivElement>(null);
  const land = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<Place, HTMLAnchorElement>());
  const edges = useRef(new Map<Place, HTMLButtonElement>());
  const [spots, setSpots] = useState<LabelSpot[]>([]);
  const goTo = useRef<Place | null>(null);

  const layOut = useCallback(() => {
    const view = pan.current!;
    const ground = land.current!;
    if (!view.clientWidth) return;
    const measured = places.flatMap(({ place, x, below, waits }) => {
      const label = labels.current.get(place);
      const edge = edges.current.get(place);
      if (!label || !edge) return [];
      return [{
        place, at: (x / 600) * ground.clientWidth, width: label.offsetWidth, height: label.offsetHeight,
        top: ground.offsetTop + label.offsetTop - (below ? 0 : label.offsetHeight),
        edge: {
          width: edge.offsetWidth, height: edge.offsetHeight,
          top: waits === undefined ? undefined : ground.offsetTop + ((56 + waits) / 600) * ground.clientWidth,
        },
      }];
    });
    const next = layOutLabels(measured, { land: ground.clientWidth, from: view.scrollLeft, width: view.clientWidth, height: view.clientHeight }, sidebarOpen ? [] : [MENU, { ...SEARCH, left: view.clientWidth - SEARCH.width, right: view.clientWidth }]);
    setSpots((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  }, [places, sidebarOpen]);

  const centre = useCallback((smooth = false) => {
    const view = pan.current!;
    view.scrollTo({ left: (view.scrollWidth - view.clientWidth) / 2, behavior: smooth ? 'smooth' : 'instant' });
  }, []);

  useLayoutEffect(() => { centre(); }, [centre]);
  useLayoutEffect(() => {
    layOut();
    const sized = new ResizeObserver(layOut);
    sized.observe(pan.current!);
    for (const label of labels.current.values()) sized.observe(label);
    return () => sized.disconnect();
  }, [layOut]);
  // A day left playing would otherwise carry on into the next page's light.
  useEffect(() => stopPlaying, []);

  // Panning from the keyboard hands focus to the label once it is in view.
  useEffect(() => {
    const place = goTo.current;
    if (!place || spots.find((spot) => spot.place === place)?.cut !== false) return;
    goTo.current = null;
    labels.current.get(place)?.focus({ preventScroll: true });
  }, [spots]);

  const panTo = (place: Place, x: number, event: MouseEvent): void => {
    const view = pan.current!;
    if (event.detail === 0) goTo.current = place;
    view.scrollTo({ left: (x / 600) * land.current!.clientWidth - view.clientWidth / 2, behavior: still ? 'instant' : 'smooth' });
  };
  const show = (next: HomeScene): void => { setScene(next); setAimed(null); };
  const lighting = (place: Place) => ({
    'data-lit': lit.includes(place) || undefined,
    onPointerEnter: (event: React.PointerEvent) => { if (event.pointerType !== 'touch') setHovered(place); },
    onPointerLeave: () => setHovered(null),
    onFocus: (event: React.FocusEvent) => { if (event.currentTarget.matches(':focus-visible')) setFocused(place); },
    onBlur: () => setFocused(null),
  });

  return (
    <main className={`relative h-full min-w-0 flex-1 ${sidebarOpen ? 'invisible md:visible' : ''}`} data-testid="home">
      <h1 className="sr-only">Home</h1>
      <div className="home-frame">
        <div ref={pan} className="home-pan" onScroll={layOut}>
          <div ref={land} className="home-land" data-scene={scene}>
            <LandscapeCanvas
              key={scene} scene={scene} home={home} className={`absolute inset-0 ${lit.length > 0 && aimed ? 'cursor-pointer' : ''}`}
              onAim={setAimed} onTrouble={() => setTroubled(true)}
              onPick={(place) => { if (!riding && (place !== 'today' || hasToday) && !lists(place)) void navigate(TO[place]); }}
            />
            {chosen !== scene && (
              <LandscapeCanvas key={chosen} scene={chosen} home={home} className="absolute inset-0 -z-10" onTrouble={() => setTroubled(true)} onReady={() => show(chosen)} />
            )}
            {places.map(({ place, name, Icon, x, y, below }) => {
              const spot = spots.find((it) => it.place === place);
              return (
                <Link
                  key={place} to={TO[place]} aria-label={spoken(place, totals, lost)} data-below={below || undefined} data-testid={`home-${place}`}
                  ref={(el) => { if (el) labels.current.set(place, el); else labels.current.delete(place); }}
                  className={`home-chip home-label ${riding || !spot || spot.cut ? 'home-away' : ''}`}
                  style={{ left: spot?.left ?? `${x / 6}%`, '--y': y, '--tip': `${spot?.tip ?? 0}px`, '--down': `${spot?.down ?? 0}px` } as CSSProperties}
                  onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && lists(place)) event.preventDefault(); }}
                  {...lighting(place)}
                >
                  <Icon size={16} strokeWidth={1.7} aria-hidden />
                  {name}
                </Link>
              );
            })}
          </div>
        </div>
        <div className="home-edges">
          {places.map(({ place, name, x }) => {
            const spot = spots.find((it) => it.place === place);
            return (
              <button
                key={place} type="button" aria-label={`Show on the map: ${spoken(place, totals, lost)}`} data-west={spot?.west || undefined} data-testid={`home-edge-${place}`}
                ref={(el) => { if (el) edges.current.set(place, el); else edges.current.delete(place); }}
                className={`home-chip home-edge ${riding || !spot?.cut ? 'home-away' : ''}`}
                style={{ top: spot?.edgeTop }} onClick={(event) => panTo(place, x, event)}
                {...lighting(place)}
              >
                {name}
                <ChevronRight size={14} strokeWidth={2.4} aria-hidden />
              </button>
            );
          })}
        </div>
      </div>
      {!sidebarOpen && (
        <button type="button" onClick={onToggleSidebar} aria-label="Open sessions sidebar" className="home-chip home-corner absolute left-3 top-3">
          <OpenerIcon><PanelLeft size={18} /></OpenerIcon>
        </button>
      )}
      {!sidebarOpen && <button type="button" onClick={() => palette.open()} data-testid="search-button" className="home-chip home-corner absolute right-3 top-3 px-3.5"><Search size={16} aria-hidden />Search</button>}
      {/* Everything that rests on the foreground shares this corner, which no label reaches. */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap-reverse items-end gap-2 [&>*]:pointer-events-auto">
        <SceneControls
          train={ride === 'running' ? 'End the ride' : ride === 'arrived' ? 'Replay the last train' : 'Last train'}
          onTrain={() => { if (ride !== 'running') centre(!still); press(); }}
          scene={chosen} onScene={chooseHomeScene}
          onOpen={() => { if (ready) prepare([chosen === 'moon' ? 'home' : 'moon'], sky, totals); }}
        />
        {ride === 'arrived' && (
          <Link to={SESSIONS} className="home-chip home-corner home-follow" data-testid="home-follow">
            {scene === 'moon' ? 'Follow to Sessions' : 'Follow to camp'} <ArrowRight size={15} aria-hidden />
          </Link>
        )}
        <BackTo chip />
        {(lost.length > 0 || troubled) && (
          <p role="status" className="home-note">
            {troubled ? 'This browser can’t draw the landscape. The names still open their pages' : (
              <>
                {`The ${new Intl.ListFormat('en-GB').format(lost.map(nameOf))} ${lost.length > 1 ? 'totals' : 'total'} can’t be read, so mist covers ${lost.length > 1 ? 'them' : 'it'}`}
                <button type="button" onClick={retry}>Try again</button>
              </>
            )}
          </p>
        )}
      </div>
    </main>
  );
}
