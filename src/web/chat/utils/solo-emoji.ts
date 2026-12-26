import { isSingleEmoji } from '@/types/message-reactions';

// Drawn as text unless a variation selector asks for the picture: ©, ™, ❤, ☝.
const TEXT_SYMBOL = /^(?!\p{Emoji_Presentation})\p{Extended_Pictographic}\uFE0E?$/u;

/** Whether `text` is one emoji and nothing else, apart from space around it. */
export function isSoloEmoji(text: string): boolean {
  const content = text.trim();
  // Words settle it at the first letter, before a long message is split into characters.
  return !/[\p{L}\s]/u.test(content) && isSingleEmoji(content) && !TEXT_SYMBOL.test(content);
}

/** Two and a half times the message text, with a line just tall enough to hold it. */
export const SOLO_EMOJI_SIZE = 'text-[35px] leading-[1.2]';
