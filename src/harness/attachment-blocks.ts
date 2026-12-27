/**
 * Attachment content blocks — validation for the image/document/text blocks the
 * composer sends alongside a user message.
 *
 * The composer (toolkit `useAttachments` → `LatticeComposer.toContentBlockParam`)
 * produces Anthropic `ContentBlockParam` values. They ride the wire as JSON on
 * the harness `/start` and `/send` bodies, so the server has to treat them as
 * untrusted input before handing them to the Agent SDK.
 *
 * Validation is strict and fails loudly: an unsupported block or media type
 * returns an error the route turns into a 400, rather than quietly dropping the
 * user's file and sending a text-only turn.
 */

import type { ContentBlockParam } from '@anthropic-ai/sdk/resources/messages/messages';
import { COMMAND_START_EXTRA_KEY } from '@liggi/agent-ui-harness/protocol';

/** Image media types the Anthropic Messages API accepts. */
const SUPPORTED_IMAGE_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;

/** Document media types the Anthropic Messages API accepts. */
const SUPPORTED_DOCUMENT_MEDIA_TYPES = ['application/pdf'] as const;

type SupportedImageMediaType = (typeof SUPPORTED_IMAGE_MEDIA_TYPES)[number];
type SupportedDocumentMediaType = (typeof SUPPORTED_DOCUMENT_MEDIA_TYPES)[number];

export type AttachmentParseResult =
  | { ok: true; blocks: ContentBlockParam[] }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate a raw `attachments` payload into Anthropic content blocks.
 *
 * Returns `{ ok: true, blocks: [] }` for a missing/empty payload — "no
 * attachments" is not an error. Anything present but malformed is an error.
 */
export function parseAttachmentBlocks(value: unknown): AttachmentParseResult {
  if (value === undefined || value === null) return { ok: true, blocks: [] };
  if (!Array.isArray(value)) return { ok: false, error: 'attachments must be an array' };

  const blocks: ContentBlockParam[] = [];

  for (let i = 0; i < value.length; i++) {
    const raw: unknown = value[i];
    if (!isRecord(raw)) return { ok: false, error: `attachments[${i}] must be an object` };

    if (raw.type === 'text') {
      if (typeof raw.text !== 'string' || raw.text.length === 0) {
        return { ok: false, error: `attachments[${i}].text must be a non-empty string` };
      }
      blocks.push({ type: 'text', text: raw.text });
      continue;
    }

    if (raw.type === 'image' || raw.type === 'document') {
      const source = raw.source;
      if (!isRecord(source)) {
        return { ok: false, error: `attachments[${i}].source must be an object` };
      }
      if (source.type !== 'base64') {
        return { ok: false, error: `attachments[${i}].source.type must be "base64"` };
      }
      if (typeof source.data !== 'string' || source.data.length === 0) {
        return { ok: false, error: `attachments[${i}].source.data must be a non-empty base64 string` };
      }
      const mediaType = source.media_type;
      if (typeof mediaType !== 'string') {
        return { ok: false, error: `attachments[${i}].source.media_type must be a string` };
      }

      if (raw.type === 'image') {
        if (!(SUPPORTED_IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
          return {
            ok: false,
            error: `attachments[${i}] unsupported image media_type "${mediaType}" (supported: ${SUPPORTED_IMAGE_MEDIA_TYPES.join(', ')})`,
          };
        }
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: mediaType as SupportedImageMediaType, data: source.data },
        });
        continue;
      }

      if (!(SUPPORTED_DOCUMENT_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
        return {
          ok: false,
          error: `attachments[${i}] unsupported document media_type "${mediaType}" (supported: ${SUPPORTED_DOCUMENT_MEDIA_TYPES.join(', ')})`,
        };
      }
      blocks.push({
        type: 'document',
        source: { type: 'base64', media_type: mediaType as SupportedDocumentMediaType, data: source.data },
      });
      continue;
    }

    return {
      ok: false,
      error: `attachments[${i}].type must be one of "image", "document", "text" (got ${JSON.stringify(raw.type)})`,
    };
  }

  return { ok: true, blocks };
}

/**
 * Build the `content` for a user message from optional attachment blocks plus
 * the typed text. Attachments come first — the Anthropic docs recommend placing
 * images before the text that refers to them.
 *
 * Returns a plain string when there are no attachments, keeping the existing
 * text-only wire shape byte-identical, unless the user's command starts behind
 * server text (`commandStart`).
 */
export function buildUserContent(
  text: string,
  attachments: readonly ContentBlockParam[] = [],
  commandStart = 0,
): string | ContentBlockParam[] {
  if (attachments.length === 0 && !commandStart) return text;
  const content: ContentBlockParam[] = [...attachments];
  if (commandStart) content.push({ type: 'text', text: text.slice(0, commandStart) });
  const message = text.slice(commandStart);
  if (message.trim().length > 0) content.push({ type: 'text', text: message });
  return content;
}

/**
 * `extra` for a message the user typed that has `front` characters of server
 * text before it, when it may be a command.
 *
 * Claude runs a command only when its text block starts with it, and reads one
 * behind a note as words. Given the note as a block of its own, it runs the
 * command and still has the note afterwards (2.1.353). Only the code that puts
 * text in front knows whose words follow and whether they may have arrived
 * before, so it says so here; nothing downstream reads the text to guess.
 * Claude decides what is a command: `/tmp is full` is read as text either way.
 */
export function commandStartExtra(message: string | undefined, front: number): Record<string, number> {
  return front > 0 && message?.startsWith('/') ? { [COMMAND_START_EXTRA_KEY]: front } : {};
}

/** Where the command starts in an input sent with this `extra`; 0 when the input goes as one text. */
export function commandStartFromExtra(extra: Record<string, unknown> | undefined): number {
  const start = extra?.[COMMAND_START_EXTRA_KEY];
  return typeof start === 'number' ? start : 0;
}
