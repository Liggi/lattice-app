/** What stays in reach when the sessions sidebar is closed: Search beside its button, and the way back on the right. */
import type { JSX } from 'react';
import { ArrowLeftRight, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCommandPalette } from '../components/CommandPalette/CommandPalette';
import { conversationTitle } from '../components/CommandPalette/command-palette-search';
import { Kbd } from '../components/shared/StateGlyph';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { KEYS, modifier, spelled, spent } from './shortcuts';
import { useVisited } from './useWayBack';

export function SearchButton(): JSX.Element {
  const palette = useCommandPalette();
  return (
    <button type="button" onClick={() => palette.open()} data-testid="search-button" aria-label="Search" title="Search" className="flex h-10 items-center gap-2 rounded-md px-2 text-[13px] text-fg-2 hover:bg-surface hover:text-fg sm:h-8 cursor-pointer">
      <Search className="size-[19px] sm:size-4" aria-hidden />
      <span className="hidden @min-[700px]/header:inline">Search</span>
      <span className="hidden gap-1 @min-[860px]/header:flex" aria-hidden><Kbd>{modifier()}</Kbd><Kbd>{KEYS.search}</Kbd></span>
    </button>
  );
}

/** On a page that is not a conversation: the last one, by name where the header has room for it. `chip` is Home's look. */
export function BackTo({ chip = false }: { chip?: boolean }): JSX.Element | null {
  const navigate = useNavigate();
  const [last] = useVisited();
  if (!last) return null;
  return (
    <button
      type="button" data-testid="back-to" onClick={spent(() => void navigate(`/c/${last.conversationId}`))}
      aria-label={`Back to ${conversationTitle(last)}`} title={`Back to ${conversationTitle(last)}`}
      className={chip
        ? 'home-chip home-corner max-w-[calc(100%-52px)] px-3.5 text-left !whitespace-normal'
        : 'ml-auto flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] leading-tight text-fg-2 hover:bg-surface hover:text-fg cursor-pointer'}
    >
      <ArrowLeftRight size={15} className="shrink-0" aria-hidden />
      <span className={chip ? '' : 'hidden min-w-0 @min-[860px]/header:inline'}>Back to {conversationTitle(last)}</span>
      <span className={`hidden gap-1 ${chip ? 'md:flex' : '@min-[640px]/header:flex'}`} aria-hidden><Kbd>{modifier()}</Kbd><Kbd>{KEYS.back}</Kbd></span>
    </button>
  );
}

/** In a conversation: an icon among the header's others, naming where it goes when pointed at. */
export function SwapButton({ className }: { className: string }): JSX.Element | null {
  const navigate = useNavigate();
  const [last] = useVisited();
  if (!last) return null;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" data-testid="swap" onClick={spent(() => void navigate(`/c/${last.conversationId}`))} aria-label={`Back to ${conversationTitle(last)}`} className={className}>
            <ArrowLeftRight className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Back to {conversationTitle(last)} ({spelled(KEYS.back)})</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
