/**
 * A tab left open across a deploy keeps running the old client: on 10 Oct
 * 2026 a phone tab showed "Just started" three hours after the build that
 * removed it went live. When the tab comes back into view, compare the main
 * bundle index.html names now with the one this page loaded, and reload if
 * they differ. Not while anything is typed, attached or being sent: then the
 * reload waits for the next time the tab is shown with none of these.
 */

import { hasUnsentAttachments } from '@liggi/agent-ui-toolkit';
import { getNetworkHealthMonitor } from './chat/services/network-health';

const MAIN_BUNDLE = /\/assets\/main-[^"'\s]+\.js/;

function loadedBundle(): string | null {
  for (const script of Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'))) {
    const match = MAIN_BUNDLE.exec(new URL(script.src, location.href).pathname);
    if (match) return match[0];
  }
  return null;
}

function somethingTyped(): boolean {
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLElement>(
    'textarea, input[type="text"], input:not([type]), [contenteditable="true"]',
  );
  return Array.from(fields).some((field) =>
    'value' in field ? field.value.trim() !== '' : (field.textContent ?? '').trim() !== '');
}

/** What the page writes for itself, much of it just as it comes back into view. */
const NOT_A_SEND = /^\/api\/(notifications\/viewing|conv\/activity-check|conv\/[^/]+\/workers\/watch|system\/telemetry\/|logs\/|timeline\/|debug\/)/;

let sending = 0;

/**
 * Counts what is being sent until its answer is in. The server acts on a
 * message whether or not the page is there to hear so, and a reload that lost
 * the answer put the message back in the composer as if it had not been sent.
 * Counted here because sends are made from many places, few through the api client.
 */
function countSends(): void {
  const send = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const answer = send(input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    if (/^(GET|HEAD)$/i.test(method) || NOT_A_SEND.test(pathname)) return answer;
    sending += 1;
    void answer.then((response) => response.clone().text()).catch(() => {}).finally(() => { sending -= 1; });
    return answer;
  };
}

/**
 * Reloads onto a build known to be newer, saying so first: it cuts off the
 * requests in flight, and 18 of the 21 stalls reported on 24 Dec 2026 came as
 * the same conversation restarted. Not for a reload someone asks for, or one
 * made because loading something failed: neither excuses a failure.
 */
export function reloadForUpdate(): void {
  getNetworkHealthMonitor().beginUpdateReload();
  window.location.reload();
}

export function installStaleBuildReload(): void {
  const loaded = loadedBundle();
  // The dev server loads /src/main.tsx, which has no build to go stale.
  if (!loaded) return;
  countSends();
  let checking = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || checking) return;
    checking = true;
    void fetch('/', { cache: 'no-store' })
      .then((response) => (response.ok ? response.text() : ''))
      .then((html) => {
        const current = MAIN_BUNDLE.exec(html)?.[0];
        if (current && current !== loaded && !somethingTyped() && !hasUnsentAttachments() && sending === 0) reloadForUpdate();
      }, () => {})
      .finally(() => { checking = false; });
  });
}
