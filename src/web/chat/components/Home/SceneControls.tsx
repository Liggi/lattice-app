import { type FormEvent, type JSX, useState } from 'react';
import { ExternalLink, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import type { Weather } from '../Landscape/art/types';
import type { HomeScene } from '../Landscape/scene';
import { chooseTown, endPreview, findTowns, forgetTown, playDay, setHour, setWeather, stopPlaying, useSky } from '../Landscape/sky';

const SCENES: Array<[HomeScene, string]> = [['home', 'Earth'], ['moon', 'Moon']];
const WEATHERS: Array<[Weather, string]> = [['clear', 'Clear'], ['cloud', 'Cloudy'], ['rain', 'Rain'], ['snow', 'Snow']];
const BUTTON = 'flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[10px] px-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffd79c]';
const QUIET = 'cursor-pointer rounded-sm py-1 text-[13px] text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffd79c]';

const hhmm = (time: number): string => {
  const minutes = Math.round(time * 60) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};

type Found = Awaited<ReturnType<typeof findTowns>>;

interface ChoiceProps<T extends string> {
  label: string;
  options: Array<[T, string]>;
  value: T;
  onChoose: (next: T) => void;
}

/** A few names side by side, with one of them chosen. */
function Choice<T extends string>({ label, options, value, onChoose }: ChoiceProps<T>): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex rounded-[11px] bg-bg/70 p-[3px]">
      {options.map(([each, name]) => (
        <button
          key={each} type="button" aria-pressed={value === each} onClick={() => onChoose(each)}
          className={`min-h-10 flex-1 cursor-pointer rounded-lg text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-[#ffd79c] ${value === each ? 'bg-[var(--color-raised)] text-fg' : 'text-fg-2 hover:text-fg'}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** Picks the town whose clock, daylight and weather the landscape follows. */
function TownPicker({ town }: { town: string | null }): JSX.Element {
  const [name, setName] = useState('');
  const [found, setFound] = useState<Found>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const run = (work: () => Promise<string>, trouble: string): void => {
    setBusy(true);
    setNote('');
    void work().then(setNote, (error: unknown) => {
      console.warn(trouble, error);
      setNote(trouble);
    }).finally(() => setBusy(false));
  };
  const search = (event: FormEvent): void => {
    event.preventDefault();
    const asked = name.trim();
    if (!asked) return;
    setFound([]);
    run(async () => {
      const towns = await findTowns(asked);
      setFound(towns);
      return towns.length ? '' : 'No town has that name. Try another spelling';
    }, 'Towns can’t be looked up just now');
  };
  const choose = (next: Found[number]): void => run(async () => {
    await chooseTown({ name: next.name, latitude: next.latitude, longitude: next.longitude });
    setFound([]);
    setName('');
    return '';
  }, `The weather in ${next.name} can’t be read just now`);

  return (
    <div className="flex flex-col gap-2">
      {town ? (
        <div className="flex items-center gap-2 text-[13px] text-fg">
          <MapPin size={15} className="shrink-0 text-fg-3" aria-hidden />
          <span className="min-w-0 flex-1 break-words">Time and weather in {town}</span>
          <button type="button" onClick={forgetTown} aria-label={`Stop following ${town}`} className="-my-2 -mr-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-fg-3 hover:text-fg">
            <X size={16} />
          </button>
        </div>
      ) : (
        <form onSubmit={search} className="flex gap-2">
          <input
            type="search" value={name} onChange={(event) => setName(event.target.value)} enterKeyHint="search"
            aria-label="Find a town and follow its time and weather" placeholder="Find a town"
            className="h-11 min-w-0 flex-1 rounded-[10px] border border-line-2 bg-bg/60 px-3 text-base text-fg placeholder:text-fg-3 focus:border-[#ffcb8a80] focus:outline-none md:text-[13px]"
          />
          <button type="submit" disabled={busy} aria-label="Find the town" className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-surface-2 text-fg-2 hover:text-fg disabled:opacity-50">
            <Search size={16} />
          </button>
        </form>
      )}
      {found.length > 0 && (
        <ul className="-mx-1 max-h-52 overflow-y-auto">
          {found.map((next) => (
            <li key={`${next.latitude},${next.longitude}`}>
              <button type="button" disabled={busy} onClick={() => choose(next)} className="flex min-h-11 w-full cursor-pointer flex-col justify-center rounded-md px-2 py-1.5 text-left text-[13px] text-fg hover:bg-surface-2 disabled:opacity-50">
                {next.name}
                {next.where && <span className="text-xs text-fg-2">{next.where}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-xs text-fg-2 empty:hidden">{busy ? 'Asking Open-Meteo…' : note}</p>
      {(town ?? found.length > 0) && (
        <a href="https://open-meteo.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-xs text-fg-2 underline-offset-2 hover:underline">
          Weather by Open-Meteo <ExternalLink size={11} aria-hidden />
        </a>
      )}
    </div>
  );
}

const LABEL = 'Landscape, time, weather and the last train';

interface SceneControlsProps {
  train: string;
  onTrain: () => void;
  scene: HomeScene;
  onScene: (next: HomeScene) => void;
  /** Someone may be about to pick the other landscape. */
  onOpen: () => void;
}

/** The landscape, its hour and weather, and the last train, kept in the corner until someone wants them. */
export function SceneControls({ train, onTrain, scene, onScene, onOpen }: SceneControlsProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const { time, weather, town, previewing, playing } = useSky();
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) onOpen(); }}>
      {/* A press outside only puts the panel away: it never opens the place underneath. */}
      {open && <div className="fixed inset-0 z-40" />}
      <PopoverTrigger className="home-chip home-corner" aria-label={LABEL}>
        <SlidersHorizontal size={18} strokeWidth={1.7} aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        side="top" align="start" sideOffset={8} collisionPadding={12} aria-label={LABEL}
        className="flex max-h-(--radix-popover-content-available-height) w-[316px] max-w-[calc(100vw-24px)] flex-col gap-4 overflow-y-auto rounded-2xl border-line-2 p-3.5 shadow-[0_12px_28px_#0006]"
      >
        <Choice label="Landscape" options={SCENES} value={scene} onChoose={onScene} />
        <div className="flex gap-2">
          <button type="button" className={`${BUTTON} bg-surface-2 text-fg hover:bg-[var(--color-raised)]`} onClick={() => { if (playing) stopPlaying(); else playDay(); setOpen(false); }}>
            {playing ? 'Stop the day' : 'Play a day'}
          </button>
          <button type="button" className={`${BUTTON} bg-[#ebc48f] text-[#30241c] hover:bg-[#f3d3a6]`} onClick={() => { setOpen(false); onTrain(); }}>
            {train}
          </button>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <label htmlFor="home-hour" className="text-fg-2">Time <span className="ml-1 tabular-nums text-fg">{hhmm(time)}</span></label>
            {previewing && <button type="button" className={QUIET} onClick={endPreview}>Back to now</button>}
          </div>
          <input
            id="home-hour" type="range" min={0} max={1439} step={1} value={Math.floor(time * 60)} aria-valuetext={hhmm(time)}
            onChange={(event) => setHour(Number(event.target.value) / 60)}
            className="h-8 w-full cursor-pointer accent-[#efb473]"
          />
        </div>
        <Choice label="Weather" options={WEATHERS} value={weather} onChoose={setWeather} />
        <TownPicker town={town} />
      </PopoverContent>
    </Popover>
  );
}
