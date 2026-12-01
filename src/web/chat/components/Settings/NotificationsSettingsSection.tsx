import { type JSX, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { Switch } from '../Feedback/FeedbackSettingsSection';
import { BTN, SettingsGroup, SettingsRow } from './settings-ui';

/** Settings → General: notifications on this device, which each device turns on for itself. */
export function NotificationsSettingsSection(): JSX.Element {
  const push = usePushNotifications();
  const [httpsUrl, setHttpsUrl] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const insecure = push.supportIssues.includes('insecure-context');

  useEffect(() => {
    if (!insecure) return;
    api.detectTailscale()
      .then((detected) => setHttpsUrl(detected.tailscaleServe?.command ? null : detected.tailscaleServe?.url ?? null))
      .catch(() => setHttpsUrl(null));
  }, [insecure]);

  const sendTest = async () => {
    setTestResult(null);
    const result = await push.sendTest();
    setTestResult(result ? `Sent to ${result.sent} device${result.sent === 1 ? '' : 's'}${result.failed ? `; ${result.failed} refused it, try again in a minute` : ''}` : 'The test could not be sent');
  };

  let reason: string | null = null;
  if (insecure) {
    reason = 'Only works on the secure (https) address';
  } else if (push.supportIssues.includes('ios-home-screen-required')) {
    reason = 'On iPhone, add Lattice to your home screen first (Share → Add to Home Screen) and open it from there';
  } else if (push.supportIssues.includes('missing-browser-apis')) {
    reason = 'This browser cannot show notifications from a web page';
  } else if (push.permission === 'denied') {
    reason = 'Allow notifications for this site in the browser’s settings';
  }
  // A switch that cannot move reads as Off, so a device that cannot have notifications says why in words.
  const stuck = push.permission === 'denied' ? 'Blocked' : push.supportIssues.length > 0 ? 'Not available' : null;

  return (
    <SettingsGroup title="Notifications" testId="notification-settings">
      <SettingsRow
        label="Notifications on this device"
        description={reason ?? undefined}
        control={(
          <>
            {push.subscribed && (
              <>
                {testResult && <span className="text-[12.5px] text-fg-3">{testResult}</span>}
                <button type="button" onClick={() => void sendTest()} className={BTN}>Send a test</button>
              </>
            )}
            {insecure && httpsUrl && (
              <a href={`${httpsUrl}${window.location.pathname}`} className={`${BTN} !no-underline`}>Open secure page</a>
            )}
            {stuck ? <span className="text-[13px] text-fg-3" data-testid="notifications-unavailable">{stuck}</span> : (
            <Switch
              checked={push.subscribed}
              disabled={!push.supported || push.loading}
              onChange={(next) => void (next ? push.subscribe() : push.unsubscribe())}
              label="Notifications on this device"
              testId="notifications-device-switch"
            />
            )}
          </>
        )}
      />
    </SettingsGroup>
  );
}
