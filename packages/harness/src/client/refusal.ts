/** The server answered a request and said no, with its reason. Any other error leaves what became of it unknown. */
export class RefusedError extends Error {}

/**
 * Whether an answer that is not ok says the server did not do what was asked.
 * A proxy's error page does not. Nor does 504, or word that the process daemon
 * went quiet: both mean the message was handed on and may have been taken.
 */
export function isRefusal(status: number, body: unknown): boolean {
  const { error, code } = (body ?? {}) as { error?: string; code?: string }
  return Boolean(error) && status !== 504 && code !== 'DAEMON_DISCONNECTED'
}

/** The error for an answer that is not ok. */
export async function refusal(resp: Response, failed: string): Promise<Error> {
  const body = await resp.json().catch(() => null) as { error?: string } | null
  const message = body?.error ?? `${failed} (${resp.status})`
  return isRefusal(resp.status, body) ? new RefusedError(message) : new Error(message)
}
