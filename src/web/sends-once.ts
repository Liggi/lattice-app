/**
 * Puts an id on each send, so that the server can tell a send the browser
 * repeated by itself from one made twice (src/middleware/send-once.ts). When the
 * connection is lost, asks the server what came of the send: one it never got
 * still fails. Done where requests leave the page because sends are made from
 * many places.
 */

import { API_TIMEOUT_MS } from './chat/config/connection';

const SEND = /^\/api\/(conv\/create|conv\/[^/]+\/resume|harness\/[^/]+\/(start|send))$/;

// Not crypto.randomUUID: it exists only on https pages.
const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function installSendIds(): void {
  const send = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    if (!SEND.test(pathname)) return send(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const id = newId();
    headers.set('X-Lattice-Send-Id', id);
    return send(input, { ...init, headers }).catch(async (error: unknown) => {
      // Within the sender's own time limit. A message has none, so the question
      // gets one: an answer that never came would hold up an update for good.
      const signal = init?.signal ?? AbortSignal.timeout(API_TIMEOUT_MS);
      if (signal.aborted) throw error;
      const answer = await send(`/api/sends/${id}?path=${encodeURIComponent(pathname)}`, { signal }).catch((failure: unknown) => {
        if (init?.signal?.aborted) throw failure;
        return null;
      });
      if (!answer || answer.status === 404) throw error;
      return answer;
    });
  };
}
