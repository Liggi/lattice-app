/**
 * The replies the coordinator's letter offers beside Reply. The page sends the
 * words; what each one means to the agent is put in front of them by the server
 * (`services/sessions/quick-replies.ts`), so that agreeing is never taken for permission.
 */
export const QUICK_REPLIES = ['Sounds good', 'What’s next?', 'Show me', 'Where are we?', 'Go ahead'] as const;
export type QuickReply = typeof QUICK_REPLIES[number];

/** The one that gives permission. The page has it confirmed before it is sent. */
export const PERMISSION: QuickReply = 'Go ahead';

export const isQuickReply = (text: unknown): text is QuickReply => (QUICK_REPLIES as readonly unknown[]).includes(text);
