/**
 * A hint a coordinator leaves under one of its replies: a connection to
 * something the reader has met before, which they may open or ignore. The page
 * shows a small study lamp there, and what the hint says only once it is opened.
 *
 * It is written with `lattice session hint`, apart from the reply, so no reader
 * of reply text (the stream, previews, notifications, copies) ever has it.
 *
 *   `hint:offered { hint }`             as it is written, during the turn
 *   `hint:placed  { messageId, hint }`  as the turn ends, naming the reply it ended on
 *
 * The page goes by the second alone. It is logged after the reply it is on, so
 * any loaded message has its hint loaded too, however far back it is.
 */
export const HINT_OFFERED_EVENT = 'hint:offered';
export const HINT_PLACED_EVENT = 'hint:placed';

/** What may be drawn beside a hint (StudyHint/pictures.ts), and what each suits. */
export const HINT_PICTURES = {
  camera: 'pictures, evaluating what a model sees, before and after',
  notebook: 'something read, written or worked out together; when nothing else fits',
  map: 'finding a way, exploring, a plan',
  radio: 'speech, signal and noise',
  scales: 'a comparison or a trade-off',
  dice: 'chance, samples, uncertainty',
  clock: 'timing, order, waiting',
  seedling: 'growth, feedback, something that takes time',
} as const;
export type HintPicture = keyof typeof HINT_PICTURES;

export interface StudyHint {
  /** What it calls to mind, which is its heading. */
  title: string;
  /** The connection itself. `**bold**` marks the part to act on. */
  note: string;
  picture: HintPicture;
}
export interface HintOfferedData { hint: StudyHint }
export interface HintPlacedData { messageId: string; hint: StudyHint }

/**
 * An open note lies over the page, and in Chat over the reply itself. At these
 * lengths it is a heading of one line and at most six lines on a phone 390
 * pixels wide, so it never needs to scroll or be cut.
 */
export const HINT_TITLE_MAX = 32;
export const HINT_NOTE_MAX = 200;

/** The hint these fields make, or what is wrong with them, without repeating what they say. */
export function readHint({ title, note, picture }: Record<string, unknown>): { hint: StudyHint } | { error: string } {
  const heading = typeof title === 'string' ? title.trim() : '', text = typeof note === 'string' ? note.trim() : '';
  if (!heading || !text) return { error: 'a hint needs a title and a note' };
  if (heading.length > HINT_TITLE_MAX) return { error: `the title is ${heading.length} characters and has room for ${HINT_TITLE_MAX}` };
  if (text.length > HINT_NOTE_MAX) return { error: `the note is ${text.length} characters and has room for ${HINT_NOTE_MAX}` };
  if (typeof picture !== 'string' || !Object.hasOwn(HINT_PICTURES, picture)) return { error: `the picture is one of ${Object.keys(HINT_PICTURES).join(', ')}` };
  return { hint: { title: heading, note: text, picture: picture as HintPicture } };
}

/** The hint on each message, by the id the page gives it. */
export function foldHints(events: readonly { type: string; data: unknown }[]): Map<string, StudyHint> {
  const byMessage = new Map<string, StudyHint>();
  for (const { type, data } of events) {
    if (type !== HINT_PLACED_EVENT) continue;
    const { messageId, hint } = data as HintPlacedData;
    byMessage.set(messageId, hint);
  }
  return byMessage;
}

const HINT_COMMAND = /(\blattice["']?|\bcli(?:-main)?\.[cm]?[jt]s["']?)(\s+session\s+hint)\s+(?!-h\b|--help\b)([^\s"']+)[\s\S]*$/;

/**
 * What the log keeps of an agent's step that writes a hint: that it wrote one,
 * and not what it says, which would otherwise show among its steps. The hint
 * itself is in `hint:offered`. Anything else is returned as it came.
 */
export function withoutHintWords(type: string, data: unknown): unknown {
  const blocks = type === 'content' ? (data as { blocks?: { type: string; input?: { command?: unknown } }[] } | null)?.blocks : undefined;
  if (!blocks?.some((block) => block.type === 'tool_use' && HINT_COMMAND.test(String(block.input?.command ?? '')))) return data;
  return {
    ...(data as object),
    blocks: blocks.map((block) => {
      const command = String(block.input?.command ?? '');
      if (block.type !== 'tool_use' || !HINT_COMMAND.test(command)) return block;
      // Codex runs everything as `/bin/zsh -lc "…"`, whose closing quote goes with the words.
      const quote = /^\S*sh\s+-l?c\s+(["'])/.exec(command)?.[1] ?? '';
      return { ...block, input: { ...block.input, command: command.replace(HINT_COMMAND, '$1$2 $3') + quote, ...('description' in block.input! && { description: 'Leave a study hint' }) } };
    }),
  };
}
