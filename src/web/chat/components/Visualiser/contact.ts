import { useEffect, useRef, useState } from 'react';
import type { DisconnectCause } from '@liggi/agent-ui-harness/client';
import { sendClientTelemetry } from '../../services/client-telemetry';
import { likelyPlatform } from '../../utils/likely-platform';

/**
 * When contact was lost, once it has been for `afterMs`; null otherwise. Each
 * loss that got that far is logged when it ends: until then there may be no
 * server to tell.
 */
export function useContactLost(lost: DisconnectCause | null, afterMs: number): number | null {
  const [lostAt, setLostAt] = useState<number | null>(null);
  const gone = lost !== null;
  const now = useRef(lost);
  now.current = lost;
  useEffect(() => {
    if (!gone) return;
    const since = Date.now();
    let shown = false;
    const timer = setTimeout(() => { shown = true; setLostAt(since); }, afterMs);
    const report = (): void => {
      if (!shown) return;
      shown = false;
      sendClientTelemetry({
        component: 'Visualiser',
        event: 'contact-lost',
        // The server does not keep anything milder.
        severity: 'warn',
        details: { cause: lost, lostForMs: Date.now() - since, ended: now.current === null ? 'reconnected' : 'left', likelyPlatform: likelyPlatform() },
      });
    };
    window.addEventListener('pagehide', report);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', report);
      report();
      setLostAt(null);
    };
    // The first cause is the one that counts: the failed attempts after it are its effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, afterMs]);
  return lostAt;
}
