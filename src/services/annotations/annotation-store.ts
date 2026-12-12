/**
 * Local store for UI annotations: one JSON file of records plus two PNGs per
 * annotation, under `<configDir>/annotations/`. Writes go through a temp file
 * and a rename so a crash never leaves half a file.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type {
  Annotation,
  AnnotationContext,
  AnnotationImageVariant,
  AnnotationStatus,
  AnnotationTarget,
  CreateAnnotationRequest,
  UpdateAnnotationRequest,
} from '../../types/annotations.js';
import { LatticeError } from '../../types/index.js';
import { parseJson } from '../../utils/json.js';
import { createLogger } from '../infrastructure/logger.js';

const logger = createLogger('AnnotationStore');

const ID_PATTERN = /^ann-[a-f0-9]{12}$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** A full-viewport capture at 2x of a 2560px-wide screen is about 4 MB; this leaves room and stops a runaway upload filling the disk. */
const MAX_PNG_BYTES = 12 * 1024 * 1024;
const MAX_NOTE_CHARS = 20_000;
const STATUSES: readonly AnnotationStatus[] = ['open', 'in_progress', 'resolved', 'dismissed'];
export const IMAGE_VARIANTS: readonly AnnotationImageVariant[] = ['crop', 'full'];

export function isAnnotationId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export function isImageVariant(value: string): value is AnnotationImageVariant {
  return (IMAGE_VARIANTS as readonly string[]).includes(value);
}

function bad(message: string): LatticeError {
  return new LatticeError('INVALID_ANNOTATION', message, 400);
}

/** Decodes a base64 PNG and checks it is one, so nothing else is written under `images/`. */
export function decodePng(data: string): Buffer {
  const base64 = data.replace(/^data:image\/png;base64,/, '');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw bad('Image is not base64');
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length > MAX_PNG_BYTES) throw bad(`Image is ${Math.round(buffer.length / 1024 / 1024)} MB; the limit is ${MAX_PNG_BYTES / 1024 / 1024} MB`);
  if (buffer.length < PNG_MAGIC.length || !buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) throw bad('Image is not a PNG');
  return buffer;
}

function str(value: unknown, field: string, max = 2_000): string {
  if (typeof value !== 'string') throw bad(`${field} must be text`);
  return value.slice(0, max);
}

function num(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad(`${field} must be a number`);
  return Math.round(value);
}

function validateTarget(raw: unknown): AnnotationTarget {
  if (!raw || typeof raw !== 'object') throw bad('target is required');
  const target = raw as Record<string, unknown>;
  if (target.kind !== 'lattice' && target.kind !== 'project') throw bad('target.kind must be lattice or project');
  const workingDirectory = str(target.workingDirectory, 'target.workingDirectory', 1_000);
  if (!path.isAbsolute(workingDirectory)) throw bad('target.workingDirectory must be an absolute path');
  return { kind: target.kind, workingDirectory, label: str(target.label, 'target.label', 200) };
}

function validateContext(raw: unknown): AnnotationContext {
  if (!raw || typeof raw !== 'object') throw bad('context is required');
  const ctx = raw as Record<string, unknown>;
  const viewport = (ctx.viewport ?? {}) as Record<string, unknown>;
  const rect = (ctx.rect ?? {}) as Record<string, unknown>;
  const components = Array.isArray(ctx.components) ? ctx.components : [];
  return {
    url: str(ctx.url, 'context.url'),
    screen: str(ctx.screen, 'context.screen', 200),
    viewport: { width: num(viewport.width, 'context.viewport.width'), height: num(viewport.height, 'context.viewport.height') },
    device: ctx.device === 'phone' ? 'phone' : 'desktop',
    mode: ctx.mode === 'region' ? 'region' : 'element',
    components: components.filter((c): c is string => typeof c === 'string').slice(0, 30).map((c) => c.slice(0, 120)),
    selector: typeof ctx.selector === 'string' ? ctx.selector.slice(0, 1_000) : null,
    rect: { x: num(rect.x, 'context.rect.x'), y: num(rect.y, 'context.rect.y'), width: num(rect.width, 'context.rect.width'), height: num(rect.height, 'context.rect.height') },
    text: typeof ctx.text === 'string' && ctx.text.trim() ? ctx.text.trim().slice(0, 500) : null,
    conversationId: typeof ctx.conversationId === 'string' && /^conv-[\w-]+$/.test(ctx.conversationId) ? ctx.conversationId : null,
  };
}

export class AnnotationStore {
  private readonly file: string;
  private readonly imagesDir: string;
  private cache: Annotation[] | null = null;

  constructor(private readonly dir: string) {
    this.file = path.join(dir, 'annotations.json');
    this.imagesDir = path.join(dir, 'images');
  }

  private load(): Annotation[] {
    if (this.cache) return this.cache;
    let list: Annotation[] = [];
    try {
      if (fs.existsSync(this.file)) {
        const parsed = parseJson(fs.readFileSync(this.file, 'utf8')) as { annotations?: unknown };
        if (Array.isArray(parsed?.annotations)) list = parsed.annotations as Annotation[];
      }
    } catch (err) {
      // A broken file is kept aside rather than overwritten, so nothing is silently lost.
      const aside = `${this.file}.broken-${Date.now()}`;
      logger.error('Could not read annotations; moved the file aside and started empty', { aside, error: err instanceof Error ? err.message : String(err) });
      try { fs.renameSync(this.file, aside); } catch { /* the read already failed; nothing more to save */ }
    }
    this.cache = list;
    return list;
  }

  private save(): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const temp = `${this.file}.tmp-${process.pid}-${randomBytes(3).toString('hex')}`;
    fs.writeFileSync(temp, JSON.stringify({ annotations: this.load() }, null, 2));
    fs.renameSync(temp, this.file);
  }

  /** Newest first. */
  list(): Annotation[] {
    return [...this.load()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  counts(): Record<AnnotationStatus, number> {
    const counts: Record<AnnotationStatus, number> = { open: 0, in_progress: 0, resolved: 0, dismissed: 0 };
    for (const item of this.load()) counts[item.status] += 1;
    return counts;
  }

  get(id: string): Annotation | null {
    if (!isAnnotationId(id)) return null;
    return this.load().find((item) => item.id === id) ?? null;
  }

  imagesDirectory(): string {
    return this.imagesDir;
  }

  imagePath(id: string, variant: AnnotationImageVariant): string {
    if (!isAnnotationId(id) || !isImageVariant(variant)) throw bad('Bad annotation id or image variant');
    return path.join(this.imagesDir, `${id}-${variant}.png`);
  }

  create(input: CreateAnnotationRequest, now = new Date()): Annotation {
    const note = str(input?.note, 'note', MAX_NOTE_CHARS).trim();
    const target = validateTarget(input?.target);
    const context = validateContext(input?.context);
    const crop = input.cropPng ? decodePng(input.cropPng) : null;
    const full = input.fullPng ? decodePng(input.fullPng) : null;
    const id = `ann-${randomBytes(6).toString('hex')}`;
    fs.mkdirSync(this.imagesDir, { recursive: true });
    const written: string[] = [];
    try {
      for (const [variant, buffer] of [['crop', crop], ['full', full]] as const) {
        if (!buffer) continue;
        const file = this.imagePath(id, variant);
        fs.writeFileSync(file, buffer);
        written.push(file);
      }
      const at = now.toISOString();
      const annotation: Annotation = {
        id,
        note,
        status: 'open',
        createdAt: at,
        updatedAt: at,
        resolvedAt: null,
        target,
        context,
        sessionId: null,
        sessionUrl: null,
        images: { crop: Boolean(crop), full: Boolean(full) },
      };
      this.load().push(annotation);
      this.save();
      return annotation;
    } catch (err) {
      for (const file of written) fs.rmSync(file, { force: true });
      throw err;
    }
  }

  update(id: string, changes: UpdateAnnotationRequest, now = new Date()): Annotation {
    const item = this.get(id);
    if (!item) throw new LatticeError('ANNOTATION_NOT_FOUND', `No annotation ${id}`, 404);
    if (changes.note !== undefined) item.note = str(changes.note, 'note', MAX_NOTE_CHARS).trim();
    if (changes.status !== undefined) {
      if (!STATUSES.includes(changes.status)) throw bad(`status must be one of ${STATUSES.join(', ')}`);
      item.status = changes.status;
      item.resolvedAt = changes.status === 'resolved' || changes.status === 'dismissed' ? now.toISOString() : null;
    }
    if (changes.sessionId !== undefined) {
      if (changes.sessionId !== null && !/^conv-[\w-]+$/.test(changes.sessionId)) throw bad('sessionId must be a conv- id');
      item.sessionId = changes.sessionId;
      item.sessionUrl = changes.sessionId ? `/c/${changes.sessionId}` : null;
    }
    item.updatedAt = now.toISOString();
    this.save();
    return item;
  }

  /** Marks the annotations as being fixed in `conversationId`. */
  linkSession(ids: string[], conversationId: string, now = new Date()): Annotation[] {
    return ids.map((id) => this.update(id, { status: 'in_progress', sessionId: conversationId }, now));
  }

  remove(id: string): boolean {
    const list = this.load();
    const at = list.findIndex((item) => item.id === id);
    if (at < 0 || !isAnnotationId(id)) return false;
    list.splice(at, 1);
    this.save();
    for (const variant of IMAGE_VARIANTS) fs.rmSync(this.imagePath(id, variant), { force: true });
    return true;
  }
}
