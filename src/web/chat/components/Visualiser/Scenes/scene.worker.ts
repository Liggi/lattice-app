/* Draws the harbour and the Moon away from the page, so that they never hold up a click, a scroll or typing. */
import { clearFlight, FLIGHT } from '../Jobs/return';
import { change, idle, type Press } from '../Jobs/station';
import { createPace } from '../../Landscape/pace';
import { keyOf } from '@/utils/project-places';
import { setCast } from '../Elsewhere/dress';
import { groundFor } from '../Walking/ground';
import { screensOf } from '../Walking/screens';
import { keepAt } from '../Camp/places';
import { createKeeping } from '../Camp/keeping';
import { createCompany, type Company } from '../Together/company';
import { type Crop, type FromPainter, type Setting, type ToPainter, type Whereabouts } from './scene';
import { prepareSteps, setStage, type Stage } from './stage';

const scope = globalThis as unknown as {
  postMessage: (message: FromPainter, transfer?: Transferable[]) => void;
  onmessage: ((event: MessageEvent<ToPainter>) => void) | null;
};
let canvas: OffscreenCanvas | null = null;
let target: OffscreenCanvasRenderingContext2D | null = null;
let stage: Stage | null = null;
let stageFor = '';
let sight: Crop = [0, 0, 0, 0];
/** Everyone, in the setting they were last seen in. */
let company: Company | null = null;
/** What the project's jobs run on, and whether it was being watched when it was last heard of. */
let machine: Press | undefined;
let watching = false;
const keeping = createKeeping();
/** Whoever the conversation is with. */
const HOST = 0;
let settingFor = '';
const companies = new Map<string, Company>();
/** The looks of those who bring their own. Somebody on the way out keeps theirs. */
let cast = new Map<number, number>();
let still = false;
/** The last request. */
let asked = 0;
/** Where everyone was in the last picture, while somebody walks. */
let onTheWay = '';
const pace = createPace();
let timer: ReturnType<typeof setTimeout> | null = null;
/** How long it has been moving in all. It goes on from where it stopped. */
let moved = 0;
let since: number | null = null;

const clock = (): number => (moved + (since === null ? 0 : performance.now() - since)) / 1000;

function rest(): void {
  pace.stop();
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (since !== null) moved += performance.now() - since;
  since = null;
}

/** Everyone in a setting. The ways between its places are worth keeping. */
function companyFor({ world, phone, place }: Setting): Company {
  const key = `${world} ${phone} ${place !== undefined} ${place?.near?.kit}`;
  let it = companies.get(key);
  if (!it) companies.set(key, it = createCompany(groundFor(world === 'moon', phone, place)));
  return it;
}

function draw(): Whereabouts[] {
  if (!stage || !target || !company) return [];
  const ready = stage.canMove();
  const sec = still || !ready ? null : clock();
  keeping.start(company, sec);
  const waits = keeping.waits(), parts = company.parts(sec).filter(({ id }) => id !== HOST || !waits), kept = keeping.stands(company, parts, sec);
  // It comes back by itself unless that would be through somebody: then the machine only shows how it ended.
  if (machine?.resultAt !== undefined && sec !== null && sec < machine.resultAt + FLIGHT && !clearFlight(machine, stage.layout.moon, parts)) {
    machine.resultAt = undefined;
  }
  // Another job came, or that one ended, while they were at the lever or nearly there: it has been thrown already.
  for (const p of parts) if (p.doing?.kind === 'engage' && (machine?.start?.who !== p.id || machine.switchAt === undefined)) {
    p.doing = undefined;
    p.aside = true;
  }
  const at = parts.map(({ id, x, y, place, asksAt }): Whereabouts => (asksAt ? { who: id, x: asksAt[0], y: asksAt[1], walking: false } : { who: id, x, y, walking: place < 0 }));
  const passing = parts.some(({ place }) => place < 0), animal = parts.find(({ id }) => id === HOST)?.animal;
  const spot = keepAt(stage.layout.phone, stage.layout.stations, company.ground.near ?? false);
  stage.draw(target, parts, sec, sight, passing ? screensOf(company.ground) : undefined, { machine, tray: company.tray(sec ?? Infinity), left: company.left(sec ?? 0), kept: kept && { ...kept, ...spot, animal } }, sec === null ? undefined : company.ride(sec), company.parked(sec));
  // Their buttons and cards go with them, a whole pixel at a time, and stay where they stop.
  const there = passing || waits ? JSON.stringify(at) : '';
  if (there !== onTheWay) scope.postMessage({ type: 'moved', asked, at });
  onTheWay = there;
  if (since === null) return at;
  if (ready) pace.next(draw);
  // The first picture doesn't wait for what only the movement needs.
  else timer = setTimeout(makeMovable, 0);
  return at;
}

/** One step at a time, so that a view asked for meanwhile isn't kept waiting for all of them. */
function makeMovable(): void {
  if (stage?.makeMovable()) timer = setTimeout(makeMovable, 0);
  else draw();
}
function prepare(left: (() => boolean | void)[]): void {
  const [step, ...others] = left;
  if (!step) return;
  const again = step();
  setTimeout(() => prepare(again ? left : others), 0);
}

scope.onmessage = ({ data }) => {
  if (data.type === 'hang') {
    canvas = data.canvas;
    target = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  } else if (data.type === 'prepare') prepare(prepareSteps(data.setting));
  else if (data.type === 'still') {
    const { setting } = data, empty = setStage({ ...setting, running: false }), { width, height } = empty.size, on = new OffscreenCanvas(width, height);
    empty.draw(on.getContext('2d', { alpha: false })!, [], null, [0, 0, width, height], undefined, { machine: setting.place?.near ? undefined : idle(setting.world, setting.phone), tray: [], left: [] }, undefined, true);
    const picture = on.transferToImageBitmap();
    scope.postMessage({ type: 'still', setting, picture }, [picture]);
  } else if (data.type === 'rest') rest();
  else {
    const { view, fresh } = data;
    const setting = `${view.world} ${view.phone} ${keyOf(view.place)}`;
    // One that comes while the picture is stopped is played out from there once it moves again.
    const goesOn = !fresh && !data.still && setting === settingFor;
    settingFor = setting;
    rest();
    company = companyFor(view);
    asked = data.asked;
    const { people, crop, landed, news, owed, keeps, brings, machine: next, ...set } = view;
    const key = JSON.stringify(set);
    sight = crop;
    // A new visit starts from a whole picture too, so that nothing of the last one is waiting out of sight.
    if (key !== stageFor || fresh) {
      stage = setStage(set);
      stageFor = key;
    }
    const { width, height } = stage!.size;
    if (canvas && (canvas.width !== width || canvas.height !== height)) {
      canvas.width = width;
      canvas.height = height;
    }
    still = data.still;
    cast = new Map([...(goesOn ? cast : []), ...people.flatMap(({ who, look }) => (look === undefined ? [] : [[who, look] as const]))]);
    setCast(cast);
    company.update(people, clock(), !goesOn, landed, news, owed);
    keeping.update(keeps, brings, { goesOn, watched: data.awake, still });
    machine = change(company, machine, next, clock(), goesOn && data.awake && watching);
    // It comes back by itself unless that would be through somebody: then the machine only shows how it ended.
  if (machine?.resultAt !== undefined && machine.result?.who !== undefined) company.stayFor(machine.result.who, machine.resultAt + FLIGHT);
    watching = data.awake && !still;
    if (data.awake && !still) since = performance.now();
    scope.postMessage({ type: 'drawn', setting: { world: view.world, phone: view.phone, place: view.place }, asked: data.asked, at: draw() });
  }
};
