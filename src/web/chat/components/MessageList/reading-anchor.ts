/** Fraction of the viewport, from its top, where the reader is taken to be reading. */
const READING_LINE = 0.33;
const WORDS_LENGTH = 40;

/**
 * What the reader is looking at, and where it sat in the list's viewport:
 * a phone's keyboard slides the whole list up the screen without moving it.
 *
 * The words themselves, not the message around them: an image loading higher
 * in the same message, or a new column width, moves the words while the
 * message's top stays put. React reuses paragraphs by position when the start
 * of a message loads, so the words are checked, and looked up again, before
 * they are trusted.
 */
export interface ReadingAnchor {
  row: Element;
  /** The words being read, or null when the reader is on something without text. */
  text: { node: Text; offset: number; words: string } | null;
  el: Element;
  top: number;
  rowBottom: number;
  scrollTop: number;
}

function charRect(node: Text, offset: number): DOMRect {
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(node, offset + 1);
  return range.getBoundingClientRect();
}

/** The child under `y`, or the nearest one below it when `y` falls in a gap. */
function childAt(parent: Element, y: number): Element | null {
  let below: Element | null = null;
  let belowTop = Infinity;
  for (const child of parent.children) {
    const rect = child.getBoundingClientRect();
    if (rect.height === 0) continue;
    if (rect.top <= y && rect.bottom > y) return child;
    if (rect.top > y && rect.top < belowTop) { below = child; belowTop = rect.top; }
  }
  return below;
}

function wordsIn(el: Element, y: number): ReadingAnchor['text'] {
  for (const node of el.childNodes) {
    if (!(node instanceof Text) || !/\S/.test(node.data)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if (range.getBoundingClientRect().bottom <= y) continue;
    // The first character on the line under `y`.
    let low = 0;
    let high = node.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      const rect = charRect(node, middle);
      // Collapsed whitespace has no box; step past it with what precedes it.
      if (rect.height === 0 || rect.bottom <= y) low = middle + 1;
      else high = middle;
    }
    while (low < node.length && /\s/.test(node.data[low]!)) low++;
    if (low < node.length) return { node, offset: low, words: node.data.slice(low, low + WORDS_LENGTH) };
  }
  return null;
}

export function anchorTo(container: HTMLElement, row: Element, el: Element, text: ReadingAnchor['text'] = null): ReadingAnchor {
  const viewport = container.getBoundingClientRect().top;
  return {
    row, el, text,
    top: (text ? charRect(text.node, text.offset) : el.getBoundingClientRect()).top - viewport,
    rowBottom: row.getBoundingClientRect().bottom - viewport,
    scrollTop: container.scrollTop,
  };
}

export function pickReadingAnchor(container: HTMLElement): ReadingAnchor | null {
  const rows = container.firstElementChild;
  if (!rows) return null;
  const box = container.getBoundingClientRect();
  const y = box.top + box.height * READING_LINE;
  // Hit testing can miss the whole list during a touch gesture. Search
  // the row bounds directly. In this reversed column the newest row is first.
  let first = 0;
  let last = rows.children.length - 1;
  while (first <= last) {
    const middle = Math.floor((first + last) / 2);
    const row = rows.children[middle]!;
    const rect = row.getBoundingClientRect();
    if (rect.top > y) first = middle + 1;
    else if (rect.bottom <= y) last = middle - 1;
    else {
      let el = row;
      for (let next = childAt(el, y); next; next = childAt(el, y)) el = next;
      return anchorTo(container, row, el, wordsIn(el, y));
    }
  }
  return null;
}

/** The first words at or below the anchor in its message, and where they are: what to remember it by after leaving. */
export function wordsToKeep(container: HTMLElement, anchor: ReadingAnchor, message: Element): { node: Text; offset: number; words: string; top: number } | null {
  if (anchor.text) return { ...anchor.text, top: anchor.top };
  const box = container.getBoundingClientRect();
  const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
  let last: { node: Text; offset: number; words: string; top: number } | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const offset = node.data.search(/\S/);
    if (offset < 0) continue;
    const rect = charRect(node, offset);
    if (rect.height === 0) continue;
    last = { node, offset, words: node.data.slice(offset, offset + WORDS_LENGTH), top: rect.top - box.top };
    if (rect.top >= box.top + box.height * READING_LINE) break;
  }
  return last;
}

/** Where the anchor sits on screen now, or null when it is gone and must be taken again. */
export function anchorTop(anchor: ReadingAnchor): number | null {
  const { text, row, el } = anchor;
  if (!text) return el.isConnected ? el.getBoundingClientRect().top : null;
  if (text.node.isConnected && text.node.data.startsWith(text.words, text.offset)) return charRect(text.node, text.offset).top;
  if (!row.isConnected) return null;
  // The words moved to another node. Repeated words say nothing about which copy was read.
  let found: { node: Text; offset: number } | null = null;
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const offset = node.data.indexOf(text.words);
    if (offset < 0) continue;
    if (found || node.data.includes(text.words, offset + 1)) return null;
    found = { node, offset };
  }
  if (!found) return null;
  anchor.text = { ...found, words: text.words };
  return charRect(found.node, found.offset).top;
}
