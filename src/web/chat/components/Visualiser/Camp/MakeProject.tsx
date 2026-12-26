import { type JSX, useState } from 'react';
import { UsersRound } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';

/** Makes this session a project. Gives why it couldn't, or null. */
export type OnMakeProject = () => Promise<string | null>;

/** What making a project does, and the button that does it. */
export function MakeProjectPanel({ name, onMake, onDone }: { name: string; onMake: OnMakeProject; onDone: () => void }): JSX.Element {
  const [making, setMaking] = useState(false), [refused, setRefused] = useState<string | null>(null);
  const make = async (): Promise<void> => {
    setMaking(true);
    setRefused(null);
    const why = await onMake();
    setMaking(false);
    if (why === null) onDone();
    else setRefused(why);
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-snug text-fg-2">
        {name} can send workers out to do parts of the work. This conversation stays as it is.
      </p>
      <p className="text-sm font-medium leading-snug text-fg">A project can’t be turned back into a single session.</p>
      {refused && <p role="alert" className="text-sm leading-snug text-rose-300">{refused}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={making} onClick={onDone} data-testid="make-project-cancel" className="min-h-10 rounded-md px-3 text-sm text-fg-2 transition-colors hover:text-fg hover:bg-surface-2 cursor-pointer touch-manipulation disabled:opacity-50 disabled:cursor-not-allowed">Cancel</button>
        <button
          type="button"
          disabled={making}
          onClick={() => void make()}
          data-testid="make-project-confirm"
          className="min-h-10 rounded-md bg-accent-soft px-3 text-sm font-medium text-accent transition-colors hover:bg-accent/20 cursor-pointer touch-manipulation disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {making ? 'Making it a project…' : 'Make a project'}
        </button>
      </div>
    </div>
  );
}

/** Beside the camp, once there is something from it to take along. */
export function MakeProjectPill({ name, onMake }: { name: string; onMake: OnMakeProject }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="scene-project" data-testid="make-project"><UsersRound size={16} aria-hidden />Make a project</button>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} collisionPadding={12} className="w-80 max-w-[calc(100vw-24px)] rounded-lg p-4 z-[100]" aria-label="Make a project">
        <MakeProjectPanel name={name} onMake={onMake} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
