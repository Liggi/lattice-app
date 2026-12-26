import { isRefusal, RefusedError } from '@liggi/agent-ui-harness/client';
import { ApiRequestError } from '../services/api/core';

/**
 * Lattice's reason when it answered a send and refused it. Null for any other
 * failure, such as a lost connection, a timeout, a proxy's error page or an
 * answer that says so itself: none shows that the message never arrived.
 */
export function refusalReason(error: unknown): string | null {
  if (error instanceof RefusedError) return error.message;
  return error instanceof ApiRequestError && isRefusal(error.status, error.details) ? error.message : null;
}
