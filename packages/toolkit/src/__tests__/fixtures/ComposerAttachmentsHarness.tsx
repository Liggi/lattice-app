import React, { useState } from 'react';
import { Composer } from '../../components/Composer';
import type { AttachmentBlock } from '../../hooks/useAttachments';

/**
 * Test harness for attaching files. Each submission is written out as
 * "mimeType:base64Length" per attachment so a test can see what was sent.
 */
export function ComposerAttachmentsHarness(): React.JSX.Element {
  const [value, setValue] = useState('');
  const [sent, setSent] = useState<string[] | null>(null);

  return (
    <div className="dark bg-zinc-950 p-3" style={{ width: 360 }}>
      <Composer
        core={{
          value,
          onChange: setValue,
          onSubmit: (_message, options) =>
            setSent(
              (options?.attachments ?? []).map(
                (a: AttachmentBlock) => `${a.mimeType}:${a.base64?.length ?? 0}`,
              ),
            ),
        }}
      />
      <output data-testid="sent">{sent === null ? '' : JSON.stringify(sent)}</output>
    </div>
  );
}

/**
 * Two sessions, one composer at a time, remounted on each switch as Lattice's
 * conversation view is.
 */
export function ComposerSessionSwitchHarness(): React.JSX.Element {
  const [sessionId, setSessionId] = useState('session-a');
  const [sent, setSent] = useState<string[] | null>(null);

  return (
    <div className="dark bg-zinc-950 p-3" style={{ width: 360 }}>
      <button onClick={() => setSessionId('session-a')}>Open A</button>
      <button onClick={() => setSessionId('session-b')}>Open B</button>
      <Composer
        key={sessionId}
        core={{
          sessionId,
          onSubmit: (_message, options) =>
            setSent((options?.attachments ?? []).map((a: AttachmentBlock) => a.fileName)),
        }}
      />
      <output data-testid="sent">{sent === null ? '' : JSON.stringify(sent)}</output>
    </div>
  );
}

/**
 * Two sessions whose sends stay open until answered. Each answer goes to the
 * oldest send still waiting.
 */
export function ComposerHeldSendHarness(): React.JSX.Element {
  const [sessionId, setSessionId] = useState('session-a');
  const [waiting] = useState<Array<(accepted: boolean) => void>>([]);

  return (
    <div className="dark bg-zinc-950 p-3" style={{ width: 360 }}>
      <button onClick={() => setSessionId('session-a')}>Open A</button>
      <button onClick={() => setSessionId('session-b')}>Open B</button>
      <button onClick={() => waiting.shift()?.(false)}>Refuse</button>
      <button onClick={() => waiting.shift()?.(true)}>Accept</button>
      <Composer
        key={sessionId}
        core={{ sessionId, onSubmit: () => new Promise<boolean>((resolve) => waiting.push(resolve)) }}
      />
    </div>
  );
}
