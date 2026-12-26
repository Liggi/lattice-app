import { sendClientTelemetry } from '../services/client-telemetry';

// BrowserRouter updates history synchronously, even before React unmounts
// the old view. Capture at the action (Undo can outlive its original header).
export function captureNavigationOrigin(action: 'archive' | 'undo-archive' | 'create' | 'branch'): () => boolean {
  const { pathname } = window.location;
  const key = (window.history.state as { key?: string } | null)?.key;
  return () => {
    const currentKey = (window.history.state as { key?: string } | null)?.key;
    if (window.location.pathname === pathname && currentKey === key) return true;
    sendClientTelemetry({ component: 'Navigation', event: 'stale-redirect-skipped', details: { action } });
    return false;
  };
}
