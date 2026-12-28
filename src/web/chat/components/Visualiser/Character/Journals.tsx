/**
 * Everybody with something in their journal in a project, for the most part
 * people who finished and left the picture long ago. On the same paper as the
 * sheets it opens, and kept as it was underneath to be come back to.
 */
import { type JSX, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import type { JournalOwner, JournalPerson } from '@/types/journal';
import type { PersonBrief } from '@/types/character';
import { drawnAs } from '@/utils/cast';
import { api } from '../../../services/api';
import { Face } from './Face';
import './sheet.css';
import './journals.css';

/** As many as a phone shows without scrolling. Finding somebody among fewer takes no searching. */
const IN_SIGHT = 8;

/** Who has a journal in this project. Asked for again whenever the list comes up, as something may have been forgotten on a sheet, and until there is anybody with every change to who is here. */
export function useJournals(project: string | null, up: boolean, briefs: Record<string, PersonBrief> | undefined): readonly JournalOwner[] {
  const [read, setRead] = useState<{ project: string; people: readonly JournalOwner[] } | null>(null);
  const people = read && read.project === project ? read.people : [], waiting = people.length === 0 ? briefs : undefined;
  useEffect(() => {
    if (project === null) return;
    let here = true;
    // Without an answer there is what there was, and the sheets say for themselves when they can't be opened.
    api.getJournalOwners(project).then((next) => { if (here) setRead({ project, people: next.people }); }, () => undefined);
    return () => { here = false; };
  }, [project, up, waiting]);
  return people;
}

const dayOf = (at: number): string => {
  const date = new Date(at), now = new Date();
  return date.toDateString() === now.toDateString() ? 'Today' : date.toLocaleDateString([], { day: 'numeric', month: 'long', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
};
const has = (text: string, words: readonly string[]): boolean => { const plain = text.toLowerCase(); return words.every((word) => plain.includes(word)); };

/** `behind` while a sheet opened from it is over it. */
export function Journals({ people, moon, behind, onOpen, onClose }: { people: readonly JournalOwner[]; moon: boolean; behind: boolean; onOpen: (who: JournalPerson) => Promise<void>; onClose: () => void }): JSX.Element {
  const [asked, setAsked] = useState(''), [opening, setOpening] = useState<string | null>(null), [searches] = useState(people.length > IN_SIGHT);
  const root = useRef<HTMLElement>(null), page = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null), [openedFrom] = useState(() => document.activeElement);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    return () => { if (document.activeElement === document.body) (openedFrom instanceof HTMLElement && openedFrom.isConnected ? openedFrom : document.querySelector<HTMLElement>('.scene-journals'))?.focus({ preventScroll: true }); };
  }, [openedFrom]);
  useLayoutEffect(() => { page.current!.scrollTop = 0; }, [asked]);

  const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const days = new Map<string, { person: JournalOwner; says: string }[]>();
  for (const person of people) {
    // Where it is the words of an older one that were found, that is the one to show.
    const found = has(person.who.name, words) ? person.entries[0] : person.entries.find(({ title, short }) => has(`${person.who.name} ${title} ${short}`, words));
    if (found) days.set(dayOf(person.at), [...(days.get(dayOf(person.at)) ?? []), { person, says: found.short }]);
  }
  const open = (who: JournalPerson): void => {
    if (opening) return;
    setOpening(who.characterId);
    void onOpen(who).finally(() => setOpening(null));
  };
  return (
    <section ref={root} className="sheet journals" data-testid="journals" data-moon={moon || undefined} data-behind={behind || undefined} data-long={searches || undefined} tabIndex={-1} role="dialog" aria-label="Journals"
      onKeyDown={(event) => { if (event.key !== 'Escape') return; event.stopPropagation(); if (asked) setAsked(''); else onClose(); }}>
      <div className="sheet-bar" data-shown>
        <h2>Journals</h2>
        <button type="button" className="sheet-close" onClick={onClose} aria-label="Close" title="Close"><X size={18} /></button>
      </div>
      {searches && <div className="journals-find"><div className="journals-search"><Search size={17} aria-hidden /><input ref={search} type="search" value={asked} onChange={(event) => setAsked(event.target.value)} placeholder="Search names and work" aria-label="Search names and work" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" onKeyDown={(event) => { /* Puts a phone's keyboard away, to see what was found. */ if (event.key === 'Enter') event.currentTarget.blur(); }} />{asked && <button type="button" aria-label="Clear search" title="Clear search" onClick={() => { setAsked(''); search.current?.focus(); }}><X size={16} /></button>}</div></div>}
      <div ref={page} className="sheet-page">
        {[...days].map(([day, there]) => (
          <section key={day}>
            <h3>{day}</h3>
            <ul>{there.map(({ person: { who }, says }) => (
              <li key={who.characterId}><button type="button" className="journals-row" aria-busy={opening === who.characterId || undefined} onClick={(event) => { /* Safari doesn't by itself, and it is where to come back to. */ event.currentTarget.focus({ preventScroll: true }); open(who); }}>
                <span className="story-face"><Face look={drawnAs(who)} moon={moon} scale={1} /></span>
                <span><b>{who.name}</b><small>{says}</small></span>
                <ChevronRight size={17} aria-hidden />
              </button></li>
            ))}</ul>
          </section>
        ))}
        {days.size === 0 && <p className="sheet-quiet">{words.length ? 'Nobody’s journal has that in it' : 'Nothing is left in anybody’s journal here'}</p>}
      </div>
    </section>
  );
}
