/**
 * Which requests held the server's one thread, for the event-loop monitor to
 * name when it reports a stall. Only a request's work up to its first await is
 * counted: a stall with little here came from later work or from a timer.
 */
let work = new Map<string, { count: number; ms: number }>();

export function noteRequestWork(request: string, ms: number): void {
  const entry = work.get(request) ?? { count: 0, ms: 0 };
  entry.count++;
  entry.ms += ms;
  work.set(request, entry);
}

/** The requests that took longest since this was last called, longest first. */
export function takeRequestWork(): { request: string; count: number; ms: number }[] {
  const taken = work;
  work = new Map();
  return [...taken]
    .map(([request, { count, ms }]) => ({ request, count, ms: Math.round(ms) }))
    .filter(({ ms }) => ms > 0)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5);
}
