/**
 * UI annotations: a note the user pins on part of a Lattice screen, with the
 * screenshots and page context an agent needs to find and fix it. Shared by
 * the annotations routes and the page.
 */

export type AnnotationStatus = 'open' | 'in_progress' | 'resolved' | 'dismissed';

export type AnnotationImageVariant = 'crop' | 'full';

export interface AnnotationRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the page records silently when the user picks an element or drags a region. */
export interface AnnotationContext {
  /** pathname + search + hash. */
  url: string;
  /** The screen in words: "Inbox / Annotations", "Jobs", "Chat". */
  screen: string;
  viewport: { width: number; height: number };
  device: 'desktop' | 'phone';
  /** `element` when one element was clicked, `region` when a box was dragged. */
  mode: 'element' | 'region';
  /** React components from the picked element outwards, nearest first. */
  components: string[];
  selector: string | null;
  rect: AnnotationRect;
  /** The element's visible text, trimmed. */
  text: string | null;
  /** The session or project the screen showed, when it showed one. */
  conversationId: string | null;
}

/** Where a fix session runs: Lattice's own source, or the project the screen showed. */
export interface AnnotationTarget {
  kind: 'lattice' | 'project';
  workingDirectory: string;
  label: string;
}

export interface Annotation {
  id: string;
  note: string;
  status: AnnotationStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  target: AnnotationTarget;
  context: AnnotationContext;
  /** The fix session working on it, once one was started. */
  sessionId: string | null;
  sessionUrl: string | null;
  images: Record<AnnotationImageVariant, boolean>;
}

export interface AnnotationListResponse {
  annotations: Annotation[];
  counts: Record<AnnotationStatus, number>;
  /** Where the page offers to send a fix by default. */
  defaultTarget: AnnotationTarget | null;
  /** The folder holding the PNGs, `<id>-crop.png` and `<id>-full.png`, for the page to show their paths. */
  imagesDir: string;
}

export interface CreateAnnotationRequest {
  note: string;
  target: AnnotationTarget;
  context: AnnotationContext;
  /** base64 PNG, with or without a `data:image/png;base64,` prefix. */
  cropPng?: string;
  fullPng?: string;
}

export interface UpdateAnnotationRequest {
  note?: string;
  status?: AnnotationStatus;
  sessionId?: string | null;
}

/** What starting a fix session needs: its first message and where it runs. */
export interface AnnotationFixBrief {
  prompt: string;
  workingDirectory: string;
  ids: string[];
}

export interface LaunchFixResponse {
  conversationId: string;
  url: string;
  annotations: Annotation[];
}
