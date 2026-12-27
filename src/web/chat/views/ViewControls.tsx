/** What the header has for the views: the way to the transcript and back, and which view this is, in the menu. */
import type { JSX } from 'react';
import { Check, ChevronLeft, MessageSquareText, Undo2 } from 'lucide-react';
import type { ViewChoice } from './choice';
import { shownAs, viewOf } from './registry';
import type { ViewControl } from './use-view';

/** One tap to the whole transcript, and one back to the view as it was left. Classic has none: its view is the transcript. */
export function TranscriptButton({ views }: { views: ViewControl }): JSX.Element | null {
  if (!viewOf(views.view).load) return null;
  const { name } = shownAs(views.view, views.variant), label = views.reading ? `Back to ${name}` : 'Transcript';
  return (
    <button
      type="button"
      data-testid="transcript-switch"
      data-reading={views.reading || undefined}
      aria-label={label}
      title={label}
      onClick={views.reading ? views.onView : views.onTranscript}
      className={`flex h-10 cursor-pointer touch-manipulation items-center justify-center rounded-md text-[13px] leading-none text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg sm:mr-1 sm:h-7 sm:px-2 ${views.reading ? 'gap-0.5 px-1' : 'w-10 gap-1.5 sm:w-auto'}`}
    >
      {views.reading ? (
        // On a phone too it says where it goes: a moon by itself would mean dark mode.
        <><ChevronLeft aria-hidden className="size-[19px] sm:size-4" /><span><span className="hidden @min-[760px]/header:inline">Back to </span>{name}</span></>
      ) : (
        <><MessageSquareText aria-hidden className="size-[19px] sm:size-4" /><span className="hidden @min-[760px]/header:inline">{label}</span></>
      )}
    </button>
  );
}

/** The views there are, each a tap away, with a view's variants under it. Nothing when there is only the one. */
export function ViewMenu({ views, onDone }: { views: ViewControl; onDone: () => void }): JSX.Element | null {
  if (views.available.length < 2) return null;
  const pick = (choice: ViewChoice | null): void => { views.choose(choice); onDone(); };
  const fallback = shownAs(views.otherwise.view, views.otherwise.variant).name;
  return (
    <div role="group" aria-label="View" data-testid="view-menu" className="flex flex-col gap-px">
      <h3 className="px-3 pt-1.5 pb-1 text-[13px] font-medium text-fg">View</h3>
      {views.available.map((view) => {
        const { name, icon: Icon, variants } = viewOf(view), chosen = view === views.view;
        const choice = { view, variant: views.variantOf(view) };
        return (
          <div key={view}>
            <button
              type="button"
              aria-pressed={chosen}
              onPointerEnter={() => views.near(choice)}
              onFocus={() => views.near(choice)}
              onClick={() => pick(choice)}
              className={`flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-sm px-3 py-2 text-left text-sm transition-colors hover:bg-surface-2 hover:text-fg sm:min-h-9 ${chosen ? 'text-fg' : 'text-fg-2'}`}
            >
              <Icon aria-hidden size={16} />
              <span className="flex-1">{name}</span>
              {chosen && <Check aria-hidden size={15} />}
            </button>
            {variants && (
              <div role="group" aria-label={`${name} world`} className="mx-1.5 mt-1.5 mb-2 flex gap-1.5">
                {Object.entries(variants).map(([variant, { name: called, picture }]) => {
                  const here = chosen && variant === views.variant;
                  return (
                    <button
                      key={variant}
                      type="button"
                      aria-pressed={here}
                      onPointerEnter={() => views.near({ view, variant })}
                      onFocus={() => views.near({ view, variant })}
                      onClick={() => pick({ view, variant })}
                      className={`min-w-0 flex-1 cursor-pointer rounded-md p-1 text-[13px] transition-colors ${here ? 'bg-line-2 font-medium text-fg' : 'text-fg-2 hover:bg-surface-2 hover:text-fg'}`}
                    >
                      <img src={picture} alt="" width={104} height={60} draggable={false} className="h-[60px] w-full rounded object-none [image-rendering:pixelated]" />
                      <span className="flex h-7 items-center justify-center gap-1">{called}{here && <Check aria-hidden size={13} />}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {views.from === 'own' && (
        <button type="button" onClick={() => pick(null)} className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-sm px-3 py-2 text-left text-sm text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg sm:min-h-9">
          <Undo2 aria-hidden size={16} />
          <span>{views.otherwise.from === 'project' ? 'Same as its project' : 'Use default'} ({fallback})</span>
        </button>
      )}
    </div>
  );
}
