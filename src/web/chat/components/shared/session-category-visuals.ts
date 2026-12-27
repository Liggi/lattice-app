/**
 * Icon + color per session category. UI-side companion to the canonical
 * taxonomy in @/types/session-categories — keep the two key sets in sync
 * (the `satisfies` clause enforces it at compile time).
 */
import { ink } from '@liggi/agent-ui-toolkit';
import {
  Activity,
  BookOpen,
  Bug,
  Compass,
  DraftingCompass,
  FlaskConical,
  Hammer,
  Merge,
  Search,
  type LucideIcon,
} from 'lucide-react';
import type { SessionCategory } from '@/types/session-categories';

export const SESSION_CATEGORY_VISUALS = {
  exploration: { color: ink('#818cf8'), icon: Compass },
  research: { color: ink('#38bdf8'), icon: BookOpen },
  investigation: { color: ink('#f59e0b'), icon: Search },
  design: { color: ink('#a78bfa'), icon: DraftingCompass },
  implementation: { color: ink('#34d399'), icon: Hammer },
  debugging: { color: ink('#fb7185'), icon: Bug },
  testing: { color: ink('#facc15'), icon: FlaskConical },
  synthesis: { color: ink('#e879f9'), icon: Merge },
  operations: { color: ink('#2dd4bf'), icon: Activity },
} as const satisfies Record<SessionCategory, { color: string; icon: LucideIcon }>;
