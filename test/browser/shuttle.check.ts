/** The Moon's shuttle comes to rest and leaves its pad without a jump: what is painted from one frame to the next, not only where it is meant to be. */
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { test, expect } from './lattice';

const root = fileURLToPath(new URL('../../', import.meta.url)), entry = 'virtual:shuttle';
const FRAMES = `
import { SETTLES, clearAt, liftsAt, rideAt } from '@/web/chat/components/Visualiser/Arrivals/ride';
import { padAt } from '@/web/chat/components/Visualiser/Orbit/shuttle';
import { studio } from '@/web/chat/components/Visualiser/Quayside/paint';
import { setStage } from '@/web/chat/components/Visualiser/Scenes/stage';

// How far the hull goes between each frame and the next, and how much of the ship and its pad is painted otherwise. Those that turn are as it comes to stand or stops standing.
window.framesOf = (phone) => {
  const stage = setStage({ world: 'moon', phone, running: false }), { width, height } = stage.size;
  while (stage.makeMovable());
  const on = new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true }), { padX, padY } = studio(phone), { x, y, k } = padAt(phone);
  const ride = rideAt({ moon: true, phone }, 1), w = Math.round(150 * k), h = Math.round(130 * k), left = Math.round(padX + x - 75 * k), top = Math.round(padY + y - 100 * k);
  clearAt(ride, ride.ready + 1);
  const at = (sec) => { stage.draw(on, [], sec, [0, 0, width, height], undefined, { tray: [], left: [] }, ride, false); return on.getImageData(left, top, w, h).data; };
  const apart = (a, b, i, j) => Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]);
  // The middle of the hull, where nothing is ever in front of it.
  const [x0, x1, y0, y1] = [45, 100, 42, 82].map((n) => Math.round(n * k));
  const goes = (a, b) => {
    let least = Infinity, by = 0;
    for (const dy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9, 10, -10, 11, -11, 12, -12, 13, -13]) {
      let sum = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) sum += apart(a, b, (v * w + u) * 4, ((v + dy) * w + u) * 4);
      if (sum < least) { least = sum; by = dy; }
    }
    return by;
  };
  const over = (from, to, turns) => {
    const seen = [];
    let last = at(from);
    for (let sec = from + 1 / 60; sec < to; sec += 1 / 60) {
      const now = at(sec);
      let other = 0;
      for (let i = 0; i < now.length; i += 4) if (apart(last, now, i, i) > 24) other++;
      seen.push({ by: goes(last, now), other: other / (w * h), turns: Math.abs(sec - turns) < 1.6 / 60 });
      last = now;
    }
    return seen;
  };
  return { lands: over(ride.docks - 0.25, ride.docks + 0.5, ride.docks + SETTLES), lifts: over(liftsAt(ride) - 0.15, liftsAt(ride) + 0.8, liftsAt(ride)) };
};`;

let script = '';
test.beforeAll(async () => {
  const made = await build({
    root, configFile: false, logLevel: 'error', resolve: { alias: { '@': `${root}src` } },
    plugins: [{ name: 'shuttle', enforce: 'pre', resolveId: (id) => (id.endsWith(entry) ? entry : undefined), load: (id) => (id === entry ? FRAMES : undefined) }],
    build: { write: false, minify: false, lib: { entry, formats: ['iife'], name: 'shuttle' } },
  });
  script = (made as { output: { code: string }[] }[])[0].output[0].code;
});

for (const phone of [false, true]) test(`it touches down and lifts off without a jump, ${phone ? 'phone' : 'desktop'}`, async ({ page }) => {
  await page.setContent('<body>');
  await page.addScriptTag({ content: script });
  const { lands, lifts } = await page.evaluate((small) => (window as unknown as { framesOf: (phone: boolean) => Record<'lands' | 'lifts', { by: number; other: number; turns: boolean }[]> }).framesOf(small), phone);
  // It comes down into the pad and goes up from it.
  expect([lands.some(({ by }) => by > 0), lifts.some(({ by }) => by < 0)]).toEqual([true, true]);
  for (const { by, other, turns } of [...lands, ...lifts]) {
    expect(Math.abs(by)).toBeLessThanOrEqual(1);
    // As it comes to stand and as it stops standing only its fans, the dust and the lights change, which is 1% of it. Its shadow in another shade is 5%.
    if (turns) expect(other).toBeLessThan(0.03);
  }
});
