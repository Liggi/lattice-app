import { api } from './api';

const inFlight = new Map<string, AbortController>();

/**
 * Loads a conversation for the query that its page and the prefetch share.
 *
 * The query starts a second load only after dropping the first, whose answer
 * nobody will read, so the second ends the first. It also skips the browser's
 * cache: Chromium may start the second before it has let go of the first, and
 * would then revalidate the part of the first it holds and wait for the rest.
 *
 * Leaving the page drops nothing: that load finishes and is kept for a return.
 * The query's own signal is not used because it would end that one too.
 */
export async function loadConversationDetails(
  conversationId: string,
  options: Omit<NonNullable<Parameters<typeof api.getConversationDetails>[1]>, 'signal' | 'cache'>,
): ReturnType<typeof api.getConversationDetails> {
  const replaced = inFlight.get(conversationId);
  replaced?.abort();
  const controller = new AbortController();
  inFlight.set(conversationId, controller);
  try {
    return await api.getConversationDetails(conversationId, {
      ...options,
      signal: controller.signal,
      cache: replaced ? 'reload' : undefined,
    });
  } finally {
    if (inFlight.get(conversationId) === controller) inFlight.delete(conversationId);
  }
}
