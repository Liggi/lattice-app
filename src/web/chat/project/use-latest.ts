import { useRef, useState } from 'react';

/** The same functions every time, each doing what the latest of its name does. */
export function useLatest<T extends object>(functions: T): T {
  const latest = useRef(functions);
  latest.current = functions;
  const [stable] = useState(() => Object.fromEntries(Object.keys(functions).map((name) => [
    name, (...given: unknown[]) => (latest.current as Record<string, (...given: unknown[]) => unknown>)[name](...given),
  ])) as T);
  return stable;
}
