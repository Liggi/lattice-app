/**
 * The ways there are of looking at a project and handling it. Each is given the
 * same `ProjectModel` and brings its own layout and ways of doing things. To add
 * one, write a component that takes `ProjectViewProps` and list it here: the
 * header's menu, Settings, the stored choices and going to the transcript and
 * back all work from this list.
 */
import type { ComponentType } from 'react';
import { Anchor, Columns3, Landmark, MessagesSquare, Moon, Mountain, type LucideIcon } from 'lucide-react';
import type { ProjectModel } from '../project/model';
import harbour from './pixel-art/harbour.png';
import moon from './pixel-art/moon.png';
import rome from './pixel-art/rome.png';

export interface ProjectViewProps {
  project: ProjectModel;
  /** Which of its variants, or '' when it has none. */
  variant: string;
  /**
   * False while the transcript is being read. The view stays mounted, so that
   * what is open in it is still open on coming back, and draws nothing.
   */
  shown: boolean;
  /** It can't go on: the transcript is shown and says so. */
  onFail: (error: unknown) => void;
}
/** What a view's file exports. */
export interface ProjectViewModule {
  /** Its elements go straight into the conversation's column, over the transcript and right before the reply box's footer. */
  default: ComponentType<ProjectViewProps>;
  /** Someone is about to choose it. */
  prepare?: (variant: string, project: ProjectModel) => void;
}

interface Named { name: string; icon: LucideIcon }
interface Variant extends Named {
  /** What tells it from the others at a glance, 104 by 60 and drawn at that size: a piece of the scene itself, cut out at its own pixels. */
  picture: string;
}
export interface ProjectViewDefinition extends Named {
  /** What it is, in Settings. */
  about: string;
  /** Kinds of the same view. The first is the one it opens with. */
  variants?: Readonly<Record<string, Variant>>;
  /** The side panel starts closed over it, for a view that shows what is in the panel itself. Opening it there leaves how it is kept elsewhere alone. */
  panel?: 'closed';
  /** Absent for Classic, whose view is the transcript itself with the panel beside it. */
  load?: () => Promise<ProjectViewModule>;
}

export const VIEWS = {
  classic: { name: 'Classic', icon: MessagesSquare, about: 'The conversation, with the project’s work in a panel beside it' },
  'pixel-art': {
    name: 'Pixel Art', icon: Mountain, about: 'A place where the agents are people at work',
    variants: { harbour: { name: 'Harbour', icon: Anchor, picture: harbour }, moon: { name: 'Moon', icon: Moon, picture: moon }, rome: { name: 'Rome', icon: Landmark, picture: rome } },
    load: () => import('./pixel-art/PixelArtView'),
  },
  board: {
    name: 'Board', icon: Columns3, about: 'Decisions, recent changes and work in progress together', panel: 'closed',
    load: () => import('./board/Board'),
  },
} as const satisfies Record<string, ProjectViewDefinition>;

export type ViewId = keyof typeof VIEWS;
export const VIEW_IDS = Object.keys(VIEWS) as ViewId[];
export const viewOf = (id: ViewId): ProjectViewDefinition => VIEWS[id];
/** What to call it where there is room for one name: the variant's, when it has them. */
export const shownAs = (id: ViewId, variant: string): Named => viewOf(id).variants?.[variant] ?? viewOf(id);
