/**
 * What a conversation has produced, read from its messages: the screenshots
 * its agents showed (gallery fences and embedded local images) and the pull
 * requests they linked, newest first. The panel reads it from the messages
 * the browser has loaded; `GET /api/conv/:id/outputs` reads it from the whole
 * log, so older outputs do not drop out of the panel when they scroll out of
 * the loaded tail.
 *
 * Pure: it imports nothing from the server, so the browser uses it too.
 */

import { parseGalleryBlock, type AgentImageNote, type GalleryMode } from '../../utils/gallery-block.js';

/**
 * Where an image was shown: in the conversation's own reply to you, or in a
 * worker's report to the coordinator (supporting work you may not have been
 * shown).
 */
export type OutputSourceKind = 'reply' | 'report';

export interface OutputImage {
  path: string;
  caption: string;
  /** The `data-message-id` the chat renders the message under (`h-…`), so notes and jumps find it. */
  messageId: string;
  /** The event seq the message starts at, when known: lets the chat page back to a message older than its loaded tail. */
  seq?: number;
  source: OutputSourceKind;
  /** The worker whose report showed it. */
  worker?: string;
}

/** One image as its message showed it, with the agent's notes. */
export interface OutputGalleryImage {
  path: string;
  caption: string;
  label?: string;
  size?: { w: number; h: number };
  notes?: AgentImageNote[];
}

/** Every image one message showed, in the order it showed them: what the viewer pages through, as in the chat. */
export interface OutputGallery {
  messageId: string;
  seq?: number;
  source: OutputSourceKind;
  worker?: string;
  /** `stepper` when the message showed them as views of one figure (a before/after); a reliable pair to compare. */
  mode: GalleryMode;
  images: OutputGalleryImage[];
}

export interface OutputLink {
  href: string;
  /** `#421`, or the link's own text. */
  label: string;
  /** The words the message gave the link, when it gave any beyond the number. */
  title?: string;
  kind: 'pr' | 'link';
}

export interface ProjectOutputs {
  /** Newest first, one entry per file. The compact shelf favours replies and holds at most OUTPUT_IMAGE_LIMIT. */
  images: OutputImage[];
  links: OutputLink[];
  /** The galleries the listed images came from, by message id. */
  galleries?: Record<string, OutputGallery>;
  /** Whether there are images beyond the shelf, for "See all". */
  more?: boolean;
}

/** One message's text, for reading outputs from. */
export interface OutputSource {
  messageId: string;
  text: string;
  seq?: number;
  source?: OutputSourceKind;
  worker?: string;
}

/** Tiles in the panel's compact shelf: two rows of the two-column grid. */
export const OUTPUT_IMAGE_LIMIT = 4;
export const OUTPUT_LINK_LIMIT = 6;
const GALLERY_FENCE = /```lattice-gallery\s*\n([\s\S]*?)```/g;
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\((\/[^)\s]+\.(?:png|jpe?g|gif|webp))\)/gi;
const MARKDOWN_LINK = /(?<!!)\[([^\]]+)\]\((https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)[^)]*\)/g;
const BARE_PR = /(?<![(\w/])(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+))(?![\w/])/g;

function prNumber(href: string): string | null {
  return /\/pull\/(\d+)/.exec(href)?.[1] ?? null;
}

export interface OutputCollectorOptions {
  /** Whether an image is worth showing; one turned away is left out of lists and galleries. */
  acceptImage?: (path: string) => boolean;
  /**
   * `shelf` (the default) keeps the panel's compact preview: up to
   * OUTPUT_IMAGE_LIMIT images, replies before worker reports. `all` keeps every
   * image, for the Outputs browser, which asks for it only when opened.
   */
  mode?: 'shelf' | 'all';
}

/** The images one message showed, in the order they appear in its text. */
function galleryOf(text: string): { mode: GalleryMode; images: OutputGalleryImage[] } {
  const found: Array<{ at: number; images: OutputGalleryImage[]; stepper: boolean }> = [];
  for (const match of text.matchAll(GALLERY_FENCE)) {
    const parsed = parseGalleryBlock(match[1] ?? '');
    if (!parsed.ok) continue;
    found.push({
      at: match.index ?? 0,
      stepper: parsed.mode === 'stepper',
      images: parsed.images.map((image) => ({
        path: image.path,
        caption: image.caption,
        ...(image.label ? { label: image.label } : {}),
        ...(image.size ? { size: image.size } : {}),
        ...(image.notes.length > 0 ? { notes: image.notes } : {}),
      })),
    });
  }
  // Images inside a fence are not markdown images; a markdown image never sits in a fence's JSON.
  for (const match of text.matchAll(MARKDOWN_IMAGE)) {
    found.push({ at: match.index ?? 0, stepper: false, images: [{ path: match[2]!, caption: match[1] ?? '' }] });
  }
  found.sort((a, b) => a.at - b.at);
  const mode: GalleryMode = found.length === 1 && found[0]!.stepper ? 'stepper' : 'gallery';
  return { mode, images: found.flatMap((entry) => entry.images) };
}

/** Collects outputs from messages given newest first. */
export class OutputCollector {
  readonly links: OutputLink[] = [];
  private readonly replies: OutputImage[] = [];
  private readonly reports: OutputImage[] = [];
  private readonly galleries = new Map<string, OutputGallery>();
  private readonly seenImages = new Set<string>();
  private readonly seenLinks = new Set<string>();
  private readonly accepted = new Map<string, boolean>();
  private readonly acceptImage: (path: string) => boolean;
  private readonly mode: 'shelf' | 'all';
  private extra = false;

  constructor(options: OutputCollectorOptions = {}) {
    this.acceptImage = options.acceptImage ?? (() => true);
    this.mode = options.mode ?? 'shelf';
  }

  private accepts(path: string): boolean {
    let ok = this.accepted.get(path);
    if (ok === undefined) {
      ok = this.acceptImage(path);
      this.accepted.set(path, ok);
    }
    return ok;
  }

  /** In shelf mode, whether more messages could still change the result. */
  get full(): boolean {
    if (this.mode === 'all') return false;
    return this.replies.length >= OUTPUT_IMAGE_LIMIT && this.extra && this.links.length >= OUTPUT_LINK_LIMIT;
  }

  add({ messageId, text, seq, source = 'reply', worker }: OutputSource): void {
    if (!text) return;
    const gallery = galleryOf(text);
    const shown = gallery.images.filter((image) => this.accepts(image.path));
    if (shown.length > 0) {
      const list = source === 'reply' ? this.replies : this.reports;
      let listed = false;
      // A stepper's images are views of one figure: its first stands for it.
      for (const image of gallery.mode === 'stepper' ? shown.slice(0, 1) : shown) {
        if (this.seenImages.has(image.path)) continue;
        this.seenImages.add(image.path);
        if (this.mode === 'shelf' && list.length >= OUTPUT_IMAGE_LIMIT) {
          this.extra = true;
          continue;
        }
        list.push({ path: image.path, caption: image.caption, messageId, ...(seq !== undefined ? { seq } : {}), source, ...(worker ? { worker } : {}) });
        listed = true;
      }
      if (listed) {
        this.galleries.set(messageId, { messageId, ...(seq !== undefined ? { seq } : {}), source, ...(worker ? { worker } : {}), mode: gallery.mode, images: shown });
      }
    }
    const link = (href: string, words: string | undefined) => {
      if (this.links.length >= OUTPUT_LINK_LIMIT || this.seenLinks.has(href)) return;
      this.seenLinks.add(href);
      const number = prNumber(href);
      const title = words?.replace(/^PR\s*/i, '').replace(new RegExp(`^#?${number}\\b\\s*`), '').trim();
      this.links.push({ href, label: number ? `#${number}` : href, title: title || undefined, kind: number ? 'pr' : 'link' });
    };
    for (const match of text.matchAll(MARKDOWN_LINK)) link(match[2]!, match[1]);
    for (const match of text.matchAll(BARE_PR)) link(match[1]!, undefined);
  }

  result(): ProjectOutputs {
    const images = shelfOrAll(this.replies, this.reports, this.mode);
    const more = this.mode === 'shelf' && (this.extra || this.replies.length + this.reports.length > images.length);
    const galleries: Record<string, OutputGallery> = {};
    for (const image of images) {
      const gallery = this.galleries.get(image.messageId);
      if (gallery) galleries[image.messageId] = gallery;
    }
    return { images, links: [...this.links], galleries, ...(more ? { more } : {}) };
  }
}

/** Replies first; in shelf mode, worker reports only fill the tiles replies leave empty. */
function shelfOrAll(replies: OutputImage[], reports: OutputImage[], mode: 'shelf' | 'all'): OutputImage[] {
  if (mode === 'all') return [...replies, ...reports];
  return [...replies, ...reports].slice(0, OUTPUT_IMAGE_LIMIT);
}

/** Outputs from messages given newest first. */
export function outputsFromSources(sources: Iterable<OutputSource>): ProjectOutputs {
  const collector = new OutputCollector();
  for (const source of sources) {
    collector.add(source);
    if (collector.full) break;
  }
  return collector.result();
}

/**
 * Both lists, newest first: `fresh` (what the browser has just streamed)
 * ahead of `indexed` (the server's read of the whole log), without repeats,
 * the shelf favouring replies as the collector does. The server's entry for
 * a message wins where both have it: it knows the seq the message starts at.
 */
export function mergeOutputs(fresh: ProjectOutputs | null, indexed: ProjectOutputs | null): ProjectOutputs | null {
  if (!fresh) return indexed;
  if (!indexed) return fresh;
  const seen = new Set<string>();
  const images = [...fresh.images, ...indexed.images].filter((image) => !seen.has(image.path) && seen.add(image.path));
  const galleries = { ...fresh.galleries, ...indexed.galleries };
  const withSeq = images.map((image) => {
    const seq = galleries[image.messageId]?.seq;
    return image.seq === undefined && seq !== undefined ? { ...image, seq } : image;
  });
  const shelf = shelfOrAll(withSeq.filter((image) => image.source === 'reply'), withSeq.filter((image) => image.source === 'report'), 'shelf');
  const links = new Set<string>();
  return {
    images: shelf,
    links: [...fresh.links, ...indexed.links].filter((link) => !links.has(link.href) && links.add(link.href)).slice(0, OUTPUT_LINK_LIMIT),
    galleries,
    ...(fresh.more || indexed.more || withSeq.length > shelf.length ? { more: true } : {}),
  };
}

/** Every image from both, `fresh` ahead, without repeats: what All outputs lists. */
export function mergeAllOutputs(fresh: ProjectOutputs | null, indexed: ProjectOutputs | null): ProjectOutputs | null {
  if (!indexed) return fresh && fresh.images.length > 0 ? fresh : null;
  if (!fresh) return indexed;
  const galleries = { ...fresh.galleries, ...indexed.galleries };
  const seen = new Set<string>();
  const images = [...fresh.images, ...indexed.images]
    .filter((image) => !seen.has(image.path) && seen.add(image.path))
    .map((image) => {
      const seq = galleries[image.messageId]?.seq;
      return image.seq === undefined && seq !== undefined ? { ...image, seq } : image;
    });
  return {
    images: [...images.filter((image) => image.source === 'reply'), ...images.filter((image) => image.source === 'report')],
    links: indexed.links,
    galleries,
  };
}
