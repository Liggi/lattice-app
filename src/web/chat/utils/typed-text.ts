import { isAttachedTextFileBlock } from '@/constants/attached-text-file';
import { isSavedImageNoteBlock } from '@/constants/saved-image-note';
import type { ChatMessage } from '../types';

/**
 * What the user typed in a message of theirs: not the files attached to it,
 * nor the note telling a coordinator where its images were saved. Each note
 * follows the images it is about, so one with no image since the last note is
 * the user's own words.
 */
export function typedText(content: ChatMessage['content']): string {
  if (typeof content === 'string') return content;
  const typed: string[] = [];
  let imageToName = false;
  for (const block of content as { type: string; text?: string }[]) {
    if (block.type === 'image') imageToName = true;
    else if (imageToName && isSavedImageNoteBlock(block)) imageToName = false;
    else if (block.type === 'text' && !isAttachedTextFileBlock(block)) typed.push(block.text ?? '');
  }
  return typed.join('\n');
}
