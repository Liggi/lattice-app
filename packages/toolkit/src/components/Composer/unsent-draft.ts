import { restoreAttachments, type Attachment } from '../../hooks/useAttachments.js';
import { storage } from '../../utils/storage.js';

/** How to add text to a draft whose composer is on screen, which holds later edits than storage does. */
const onScreen = new Map<string, (text: string) => void>();

/** Registers the composer showing a draft. Returns how to undo that. */
export function showsDraft(draftKey: string, putBack: (text: string) => void): () => void {
  onScreen.set(draftKey, putBack);
  return () => {
    if (onScreen.get(draftKey) === putBack) onScreen.delete(draftKey);
  };
}

/** What was not sent, then whatever has been typed since. */
export const withUnsent = (unsent: string, since: string): string => (since.trim() ? `${unsent}\n\n${since}` : unsent);

/**
 * Puts a message that was not accepted back in the draft it came from, whether
 * or not that draft is still on screen, ahead of anything added to it since.
 */
export function restoreUnsent(draftKey: string, text: string, attachments: Attachment[]): void {
  restoreAttachments(draftKey, attachments);
  if (!text.trim()) return;
  const putBack = onScreen.get(draftKey);
  if (putBack) putBack(text);
  else storage.set(draftKey, withUnsent(text, storage.get(draftKey, '')));
}
