/**
 * A fixed colour that was chosen for a dark page. A host showing light colours
 * sets `--ink-l` and `--ink-c`, which deepen it and keep its hue; without them
 * it is the colour as given.
 */
export function ink(colour: string): string {
  return `oklch(from ${colour} var(--ink-l, l) var(--ink-c, c) h)`;
}
