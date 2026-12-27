/** Where someone's card goes: beside them, with a stem to them, and clear of everybody else. */

/** Someone in the picture, by their feet and size, in screen pixels from its corner. */
export interface Figure { who: number; left: number; top: number; width: number; height: number; walking?: boolean }
/** The part of the picture in view. */
interface Room { x: number; y: number; width: number; height: number }

/** Any narrower and an assignment of the usual length, about sixty letters, runs to four lines and more. */
const WIDTHS = [264, 220];
/** Still better beside its worker at one of these than away from them. */
const NARROW = [198, 166];
/** Narrower than this breaks up a job's name and count. */
const JOB = 240;
/** A phone held sideways can leave under 100px of picture. There a card is wide and low, with its job beside the words. */
const LOW = [320, 380, 440, 520];
const lowRoom = ({ width, height }: Room): boolean => height < 200 && width >= 600;
type Side = 'above' | 'below' | 'left' | 'right';
interface Fit { cost: number; x: number; y: number; pin: number; stem: number; width: number; side: Side }
const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(n, high));

/**
 * Tries a direct pointer first. Among many people the pointer can run on
 * through an empty strip, as long as it and the card both clear everyone. With
 * no such place, the card still goes next to them, over as little of the others
 * as it can. Only in a view too small for that does it go along the top edge
 * and point down at them, or under their feet if it would cover them there.
 */
export function placeCard(room: Room, card: HTMLElement, person: Figure, everyone: readonly Figure[]): void {
  const { width: W, height: H } = room;
  const inRoom = (figure: Figure): Figure => ({ ...figure, left: figure.left - room.x, top: figure.top - room.y });
  const active = inRoom(person);
  card.dataset.side = '';
  const boxes = everyone.map(inRoom).map(({ left, top, width, height }) => ({ x0: left - width * 0.52 - 3, x1: left + width * 0.52 + 3, y0: top - height - 3, y1: top + 4 }));
  let best = null as Fit | null;
  const widths = widthsFor(room, card);
  for (const width of widths) {
    widen(card, width);
    const [w, h] = [card.offsetWidth, card.offsetHeight];
    for (const side of ['above', 'below', 'left', 'right'] as const) {
      const vertical = side === 'above' || side === 'below';
      const back = side === 'above' || side === 'left';
      const central = vertical ? active.left : active.top - Math.min(24, active.height / 2);
      const anchors = vertical ? [0, -0.23, 0.23, -0.46, 0.46].map((part) => central + active.width * part)
        : [central, active.top - active.height * 0.8, active.top - active.height * 0.32];
      const edge = vertical ? (back ? active.top - active.height : active.top) : active.left + (back ? -1 : 1) * active.width / 2;
      const start = Math.round(back ? edge - 7 - (vertical ? h : w) : edge + 7);
      const extent = vertical ? w : h;
      const limit = vertical ? H - h : W - w;
      for (const anchor of anchors) {
        // The nearest gaps, along the edges of the people around as well.
        const options = [anchor - extent * 0.5, anchor - 14, anchor - extent + 14, ...boxes.flatMap((b) => [Math.ceil(vertical ? b.x1 : b.y1), Math.floor(vertical ? b.x0 : b.y0) - extent])];
        for (const option of options) {
          const offset = Math.round(clamp(option, 6, (vertical ? W : H) - extent - 6));
          const pin = anchor - offset;
          if (pin < 12 || pin > extent - 12) continue;
          let at = start;
          for (let j = 0; j <= boxes.length; j++) {
            const [x, y] = vertical ? [offset, at] : [at, offset];
            const blocker = boxes.find((b) => b.x0 < x + w && b.x1 > x && b.y0 < y + h && b.y1 > y);
            if (!blocker) break;
            at = back ? Math.floor(vertical ? blocker.y0 - h : blocker.x0 - w) : Math.ceil(vertical ? blocker.y1 : blocker.x1);
          }
          const stem = Math.abs(start - at);
          if (at < 6 || at > limit - 6 || stem > 116) continue;
          const [from, to] = back ? [at + (vertical ? h : w), edge - 5] : [edge + 5, at];
          if (stem > 0 && boxes.some((b) => vertical
            ? b.x0 < anchor + 1 && b.x1 > anchor - 1 && b.y0 < to && b.y1 > from
            : b.y0 < anchor + 1 && b.y1 > anchor - 1 && b.x0 < to && b.x1 > from)) continue;
          // Pointing at a shoulder, or from far off, is for when nothing better fits.
          const awkward = (vertical && Math.abs(anchor - central) > active.width * 0.3) || stem > 96;
          const cost = (awkward ? 200 : 0) + Math.abs(anchor - central) * 0.35 + stem * 0.85 + Math.abs(pin / extent - 0.5) * 26
            + Math.abs(widths[0] - width) * 0.12 + (side === 'above' ? 0 : vertical ? 4 : 11) + h * 0.11;
          if (!best || cost < best.cost) best = { cost, x: vertical ? offset : at, y: vertical ? at : offset, pin, stem, width, side };
        }
      }
    }
    if (best && best.cost < 13) break;
  }
  const others = everyone.filter(({ who }) => who !== person.who).map(inRoom);
  best ??= touching(room, card, active, others, widths);
  if (!best && !isPerson(card) && !lowRoom(room) && !card.querySelector('[data-testid="scene-job"], .press-jobs')) best = touching(room, card, active, others, NARROW);
  if (best) {
    widen(card, best.width);
    card.style.left = `${room.x + best.x}px`;
    card.style.top = `${room.y + best.y}px`;
    card.style.setProperty('--pin', `${best.pin}px`);
    card.style.setProperty('--stem', `${best.stem}px`);
    card.dataset.side = best.side;
    return;
  }
  widen(card, Math.min(342, W - 14));
  const left = Math.round((W - card.offsetWidth) / 2);
  const [h, head] = [card.offsetHeight, active.top - active.height];
  const under = head < h + 20 && H - active.top > head;
  const top = under ? Math.max(6, Math.min(Math.round(active.top) + 20, H - h - 6)) : 6;
  card.style.left = `${room.x + left}px`;
  card.style.top = `${room.y + top}px`;
  card.style.setProperty('--pin', `${active.left - left}px`);
  card.style.setProperty('--pointer-y', `${under ? Math.min(active.top + 1 - top, -6) : Math.max(head - 20, h)}px`);
  card.dataset.side = under ? 'under' : 'ledge';
}

/** Somebody's card keeps its width when what they did before comes in. */
const isPerson = ({ dataset }: HTMLElement): boolean => dataset.person !== undefined;

/** No wider than its words need, except for a person's, and with a job, whose name Safari would wrap too early. */
function widen(card: HTMLElement, width: number): void {
  card.style.maxWidth = `${width}px`;
  card.style.minWidth = isPerson(card) || card.querySelector('[data-testid="scene-job"],.press-jobs') ? `${width}px` : '';
}

/**
 * Lays the card out for the room there is, and says the widths at which all of
 * it shows at once or, if there are none, the one that needs the least
 * scrolling. Whatever is on it, it ends inside the view.
 */
function widthsFor(room: Room, card: HTMLElement): readonly number[] {
  const low = lowRoom(room), job = card.querySelector('[data-testid="scene-job"]') !== null, most = room.width - 14;
  card.style.setProperty('--room', `${room.height - 14}px`);
  card.style.width = 'max-content';
  if (card.querySelector('.press-jobs')) return [Math.min(293, most)];
  if (isPerson(card)) return [Math.min(420, most), Math.min(360, most)];
  const widths = (low ? LOW : room.width < 700 ? [...WIDTHS, Math.min(342, most)] : [320, ...WIDTHS]).filter((width) => width >= (!job ? 0 : low ? 380 : JOB) && width <= most);
  const whole = widths.filter((width) => { widen(card, width); return card.offsetHeight < room.height - 12; });
  return whole.length ? whole : [Math.max(...widths, Math.min(JOB, most))];
}

/**
 * For a crowd it can't clear: still next to whoever it is about, where it
 * covers the least of the others. A card across the picture from its worker
 * could be anybody's. The coordinator, who may be asking something, counts twice.
 */
function touching({ width: W, height: H }: Room, card: HTMLElement, active: Figure, others: readonly Figure[], widths: readonly number[]): Fit | null {
  let best = null as Fit | null;
  for (const width of widths) {
    widen(card, width);
    const [w, h] = [card.offsetWidth, card.offsetHeight];
    for (const side of ['above', 'below', 'left', 'right'] as const) {
      const vertical = side === 'above' || side === 'below', back = side === 'above' || side === 'left';
      const [extent, across] = vertical ? [w, W] : [h, H];
      const anchor = vertical ? active.left : clamp(active.top - Math.min(24, active.height / 2), 20, H - 20);
      const edge = vertical ? (back ? active.top - active.height : active.top) : active.left + (back ? -1 : 1) * active.width / 2;
      for (const stem of [0, 20, 40, 60]) {
        const ideal = Math.round(back ? edge - 7 - stem - (vertical ? h : w) : edge + 7 + stem);
        // A few pixels short of room over someone, the card comes down over their hat, though not over a bubble: that beats one with no arrow at them.
        const at = side === 'above' && ideal < 6 && ideal >= (active.height > active.width * 1.6 ? 0 : -active.height / 4 - 1) ? 6 : ideal;
        if (at < 6 || at + (vertical ? h : w) > (vertical ? H : W) - 6) continue;
        for (let along = 14; along <= extent - 14; along += 8) {
          const offset = Math.round(clamp(anchor - along, 6, across - extent - 6)), pin = anchor - offset;
          if (pin < 14 || pin > extent - 14) continue;
          const [x, y] = vertical ? [offset, at] : [at, offset];
          const covered = others.reduce((sum, { who, left, top, width: wide, height: tall }) => {
            const part = Math.max(0, Math.min(x + w, left + wide / 2) - Math.max(x, left - wide / 2)) * Math.max(0, Math.min(y + h, top) - Math.max(y, top - tall)) / (wide * tall);
            return sum + part * (who === 0 ? 2 : 1);
          }, 0);
          const cost = covered * 200 + stem * 0.5 + h * 0.11 + Math.abs(pin / extent - 0.5) * 10;
          if (!best || cost < best.cost) best = { cost, x, y, pin, stem, width, side };
        }
      }
    }
  }
  return best;
}

/** Over the head of someone on their way somewhere, and along with them, out of view if that is where they go. */
export function carryCard(room: Room, card: HTMLElement, { left, top, height }: Figure): void {
  widen(card, widthsFor(room, card)[0]);
  const [w, h] = [card.offsetWidth, card.offsetHeight];
  const over = top - height - 7 - h;
  const above = over >= room.y + 6;
  const x = clamp(clamp(Math.round(left - w / 2), room.x + 6, room.x + room.width - w - 6), Math.round(left) - w + 12, Math.round(left) - 12);
  card.style.left = `${x}px`;
  // With no room under them either, it covers them rather than losing its end, and leaves the view only once they have.
  const end = room.y + room.height;
  const under = Math.min(top + 7, end - h - 6 + Math.max(0, top - height - end));
  card.style.top = `${Math.round(above ? over : under)}px`;
  card.style.setProperty('--pin', `${left - x}px`);
  card.style.setProperty('--stem', '0px');
  card.dataset.side = above ? 'above' : 'below';
}
