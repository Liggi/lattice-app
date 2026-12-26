import { type JSX, useState } from 'react';
import { Anchor, Check, ChevronDown, History, MessageSquare, Rocket, type LucideIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

/** A conversation as a picture. */
export type Picture = 'harbour' | 'moon';
/** The conversation as its messages, or as a picture of it. */
export type Look = 'chat' | Picture;
export interface LookControl {
  look: Look;
  /** The picture the switch goes to from the chat: the one on show, or this conversation's last. */
  picture: Picture;
  /** Those on offer. */
  pictures: readonly Picture[];
  onLook: (look: Look) => void;
  /** Someone is about to pick this one. */
  onNear: (look: Look) => void;
  /** Whether the pictures leave the conversation to the chat, as they used to. Absent where there is nothing to choose. */
  classic?: { on: boolean; onChange: (on: boolean) => void };
}

const LOOKS: Record<Look, { name: string; icon: LucideIcon }> = {
  chat: { name: 'Chat', icon: MessageSquare },
  harbour: { name: 'Harbour', icon: Anchor },
  moon: { name: 'Moon', icon: Rocket },
};

/** Whether there is anything to choose beyond the switch itself. */
export const hasChoices = ({ pictures, classic }: LookControl): boolean => pictures.length > 1 || Boolean(classic);

/** Which picture the switch goes to, one to a row, for a menu. Picking one shows it. */
export function PictureRows({ picture, pictures, onLook, classic }: LookControl): JSX.Element {
  return (
    <>
      <div role="group" aria-label="Scene" className="flex flex-col gap-px">
        <span aria-hidden className="px-3 pt-1 pb-0.5 text-xs text-fg-3 sm:hidden">Scene</span>
        {pictures.map((each) => {
          const { name, icon: Icon } = LOOKS[each];
          return (
            <button
              key={each}
              type="button"
              aria-pressed={picture === each}
              onClick={() => onLook(each)}
              className={`flex items-center gap-3 w-full px-3 py-2 rounded-sm text-sm cursor-pointer touch-manipulation hover:bg-surface-2 hover:text-fg ${picture === each ? 'text-fg' : 'text-fg-2'}`}
            >
              <Icon size={16} />
              <span className="flex-1 text-left">{name}</span>
              {picture === each && <Check size={15} aria-hidden className="text-fg-2" />}
            </button>
          );
        })}
      </div>
      {classic && (
        <button
          type="button"
          aria-pressed={classic.on}
          onClick={() => classic.onChange(!classic.on)}
          data-testid="classic-switch"
          className={`mt-1 flex items-center gap-3 w-full border-t border-line px-3 pt-3 pb-2 text-sm cursor-pointer touch-manipulation hover:text-fg ${classic.on ? 'text-fg' : 'text-fg-2'}`}
        >
          <History size={16} />
          <span className="flex-1 text-left">Classic chat</span>
          {classic.on && <Check size={15} aria-hidden className="text-fg-2" />}
        </button>
      )}
    </>
  );
}

/**
 * The chat on one side and the picture on the other, always in the same place.
 * On a phone it is one button with both icons, and a tap anywhere on it changes
 * sides; which picture is in the header's menu. Wider, each side is a button,
 * by name where the header has room, and an arrow beside them has the pictures.
 */
export function LookSwitch({ sharing = false, ...control }: LookControl & { /** Search is in the header too. */ sharing?: boolean }): JSX.Element {
  const { look, picture, onLook, onNear, pictures, classic } = control;
  const [open, setOpen] = useState(false);
  const named = sharing ? '@min-[860px]/header:inline' : '@min-[640px]/header:inline';
  const unnamed = sharing ? '@min-[860px]/header:hidden' : '@min-[640px]/header:hidden';
  const roomy = sharing ? '@min-[860px]/header:min-w-[68px]' : '@min-[640px]/header:min-w-[68px]';
  const sides: readonly Look[] = ['chat', picture];
  const other = look === 'chat' ? picture : 'chat';
  const lit = (each: Look): string => (look === each ? 'bg-surface-2 text-fg' : 'text-fg-2');
  return (
    <>
      <button
        type="button"
        aria-label={`Show ${LOOKS[other].name}`}
        onPointerDown={() => onNear(other)}
        onClick={() => onLook(other)}
        data-testid="look-switch-phone"
        data-look={look}
        className="ml-1 flex h-10 shrink-0 cursor-pointer touch-manipulation items-center px-0.5 sm:hidden"
      >
        <span className="flex rounded-lg bg-surface p-0.5">
          {sides.map((each) => {
            const { icon: Icon } = LOOKS[each];
            return <span key={each === 'chat' ? each : 'picture'} className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${lit(each)}`}><Icon size={16} aria-hidden /></span>;
          })}
        </span>
      </button>
      <div className="mr-1.5 hidden rounded-md bg-surface p-0.5 sm:flex">
        <div role="group" aria-label="Show this conversation as" data-testid="look-switch" className="flex">
          {sides.map((each) => {
            const { name, icon: Icon } = LOOKS[each];
            return (
              <button
                key={each === 'chat' ? each : 'picture'}
                type="button"
                aria-label={name}
                aria-pressed={look === each}
                title={name}
                onPointerEnter={() => onNear(each)}
                onFocus={() => onNear(each)}
                onClick={() => { if (look !== each) onLook(each); }}
                className={`flex h-7 items-center justify-center rounded px-2.5 text-[13px] leading-none transition-colors cursor-pointer ${each === 'chat' ? '' : roomy} ${lit(each)} ${look === each ? '' : 'hover:text-fg'}`}
              >
                <Icon size={15} aria-hidden className={unnamed} />
                <span className={`hidden ${named}`}>{name}</span>
              </button>
            );
          })}
        </div>
        {hasChoices(control) && (
          <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) pictures.forEach(onNear); }}>
            <PopoverTrigger asChild>
              <button type="button" aria-label="Choose a scene" title="Choose a scene" data-testid="look-choices" className={`flex h-7 w-6 items-center justify-center rounded transition-colors cursor-pointer ${open ? 'text-fg' : 'text-fg-2 hover:text-fg'}`}>
                <ChevronDown size={14} aria-hidden />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={8}
              onOpenAutoFocus={(event) => event.preventDefault()}
              className="w-44 p-1.5 bg-surface border border-line rounded-lg shadow-none z-[100]"
            >
              <PictureRows
                {...control}
                onLook={(next) => { setOpen(false); onLook(next); }}
                classic={classic && { on: classic.on, onChange: (on) => { setOpen(false); classic.onChange(on); } }}
              />
            </PopoverContent>
          </Popover>
        )}
      </div>
    </>
  );
}
