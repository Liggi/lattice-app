/**
 * Settings as a page. On desktop a grouped Settings nav with Back replaces the
 * sessions sidebar and each section opens on its own heading; on a phone the
 * sections are tabs under a Back header.
 */

import { type JSX, useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ErrorBoundary } from '../ErrorBoundary';
import { NavJoin } from '../shared/NavJoin';
import { useSessionTabNavigation } from '../../hooks/useSessionTabNavigation';
import { GeneralSection } from './GeneralSection';
import { ModelsSection } from './ModelsSection';
import { BackgroundSection } from './BackgroundSection';
import { SystemSection } from './SystemSection';
import { SettingsHeaderSlot } from './settings-ui';
import {
  isSettingsSection, MOVED_SECTIONS, SETTINGS_SECTIONS,
  type SettingsLocationState, type SettingsSectionId,
} from './settings-route';

/** `/settings` lands on General, keeping where it was opened from. */
export function SettingsIndexRedirect(): JSX.Element {
  const location = useLocation();
  return <Navigate to={`/settings/general${location.search}`} replace state={location.state as unknown} />;
}

function SectionContent({ id, onOpenSection }: { id: SettingsSectionId; onOpenSection: (id: SettingsSectionId) => void }): JSX.Element {
  switch (id) {
    case 'general': return <GeneralSection />;
    case 'models': return <ModelsSection />;
    case 'background': return <BackgroundSection onOpenEndpoints={() => onOpenSection('models')} />;
    case 'system': return <SystemSection />;
  }
}

/** Underlined section tabs; they scroll sideways on a phone rather than wrap. */
function SectionTabs({ active, onSelect }: { active: SettingsSectionId; onSelect: (id: SettingsSectionId) => void }): JSX.Element {
  return (
    <div
      role="tablist"
      aria-label="Settings sections"
      className="flex items-center gap-4 overflow-x-auto border-b border-line/60 [scrollbar-width:none] sm:gap-5 [&::-webkit-scrollbar]:hidden"
    >
      {SETTINGS_SECTIONS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={active === id}
          data-testid={`settings-tab-${id}`}
          onClick={() => onSelect(id)}
          className={`relative shrink-0 whitespace-nowrap py-2.5 text-[13px] transition-colors cursor-pointer ${
            active === id
              ? 'font-medium text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-fg'
              : 'text-fg-3 hover:text-fg-2'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The takeover's left rail: Back and the title in one row, then the four sections. */
function SettingsNav({ active, onSelect, onBack }: { active: SettingsSectionId; onSelect: (id: SettingsSectionId) => void; onBack: () => void }): JSX.Element {
  const [rail, setRail] = useState<HTMLElement | null>(null);
  return (
    <aside ref={setRail} className="nav-join-rail nav-join-host relative hidden h-full w-[240px] shrink-0 flex-col bg-bg-2 md:flex" data-testid="settings-nav">
      <NavJoin host={rail} selector="[aria-current='page']" />
      <div className="px-3 pt-4 pb-3">
        <button
          type="button"
          onClick={onBack}
          data-testid="settings-back"
          aria-label="Back to Lattice (Esc)"
          title="Back (Esc)"
          className="nav-row group flex h-8 w-full items-center gap-2 rounded-md px-2 text-fg hover:bg-surface transition-colors cursor-pointer"
        >
          <ArrowLeft size={16} className="text-fg-3 group-hover:text-fg-2" />
          <h1 className="text-[15px] font-semibold tracking-[-0.01em]">Settings</h1>
        </button>
      </div>
      <nav className="flex flex-col gap-px px-3 pt-1" aria-label="Settings sections">
        {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            aria-current={active === id ? 'page' : undefined}
            data-testid={`settings-nav-${id}`}
            className={`nav-row flex h-8 items-center gap-2.5 rounded-md px-2 text-[13.5px] transition-colors cursor-pointer ${
              active === id ? 'bg-surface text-fg' : 'text-fg-2 hover:bg-surface/60 hover:text-fg'
            }`}
          >
            <Icon size={16} className={active === id ? 'text-fg-2' : 'nav-row-dim text-fg-3'} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </aside>
  );
}

/**
 * The section's own heading, with room on its right for the section's one
 * page-level action. On a phone the tabs name the section, so only the action shows.
 */
function SectionHeader({ label, onSlot }: { label: string; onSlot: (slot: HTMLElement | null) => void }): JSX.Element {
  return (
    <header className="flex items-center justify-end gap-4 pb-3 [&:has(>div:empty)]:hidden md:mb-8 md:min-h-8 md:justify-between md:pb-0 md:[&:has(>div:empty)]:flex">
      <h2 className="hidden text-[22px] font-semibold tracking-[-0.015em] text-fg md:block">{label}</h2>
      <div ref={onSlot} className="flex shrink-0 items-center gap-2" />
    </header>
  );
}

export function SettingsPage(): JSX.Element {
  const { section } = useParams<{ section: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  useSessionTabNavigation(undefined);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const from = (location.state as SettingsLocationState | null)?.from;

  const select = useCallback((id: SettingsSectionId) => {
    void navigate(`/settings/${id}${location.search}`, { replace: true, state: location.state as unknown });
  }, [location.search, location.state, navigate]);
  const back = useCallback(() => { void navigate(from && !from.startsWith('/settings') ? from : '/'); }, [from, navigate]);

  // Esc leaves Settings, unless it is closing something or editing a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back]);

  const moved = section ? MOVED_SECTIONS[section] : undefined;
  if (moved) return <Navigate to={`/settings/${moved}${location.search}`} replace state={location.state as unknown} />;
  if (!isSettingsSection(section)) return <Navigate to={`/settings/general${location.search}`} replace state={location.state as unknown} />;
  const meta = SETTINGS_SECTIONS.find(({ id }) => id === section);
  const label = meta?.label ?? 'Settings';
  const content = (
    <SettingsHeaderSlot.Provider value={headerSlot}>
      <ErrorBoundary key={section} name={`Settings ${label}`} inline>
        <SectionContent id={section} onOpenSection={select} />
      </ErrorBoundary>
    </SettingsHeaderSlot.Provider>
  );

  return (
    <div className="flex h-full overflow-hidden" data-testid="settings-page">
      <SettingsNav active={section} onSelect={select} onBack={back} />
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-bg" aria-label="Settings">
        <div className="shrink-0 px-4 md:hidden">
          <div className="-ml-2 flex h-[52px] items-center gap-1.5">
            <button type="button" onClick={back} aria-label="Back" data-testid="settings-back-phone" className="flex h-10 w-10 items-center justify-center ui-icon-btn touch-manipulation">
              <ArrowLeft size={20} />
            </button>
            <h1 className="text-[16px] font-semibold tracking-[-0.01em] text-fg">Settings</h1>
          </div>
          <SectionTabs active={section} onSelect={select} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          {/* One width for every section, so switching sections never moves the heading or the cards. */}
          <div className="mx-auto w-full max-w-[50rem] px-4 pt-6 pb-24 md:px-10 md:pt-14" data-testid="settings-column">
            <SectionHeader label={label} onSlot={setHeaderSlot} />
            <div>{content}</div>
          </div>
        </div>
      </main>
    </div>
  );
}
