/** Shared shapes for the drawing. Colours, points and facings are plain number arrays, as the brushes write them. */
export type RGB = number[];
export type Point = number[];
/** How far a surface faces right, and how far up. */
export type Face = number[];
export type Ctx = OffscreenCanvasRenderingContext2D;
export type Random = () => number;

export type Weather = 'clear' | 'cloud' | 'rain' | 'snow';
/** The hour and the weather a picture is drawn for. Times are hours of the day. */
export interface Sky {
  time: number;
  rise: number;
  set: number;
  weather: Weather;
}

/** One picture's worth of surfaces, and the brushes that write to it. */
export interface Sheet {
  w: number;
  h: number;
  left: number;
  top: number;
  /** Material, facing, tone, distance, depth, height up a mountain, snow, and whose place it is. */
  M: Uint8Array;
  NX: Int8Array;
  NY: Int8Array;
  T: Int8Array;
  A: Uint8Array;
  Z: Uint16Array;
  UP: Uint8Array;
  SN: Uint8Array;
  O: Uint8Array;
  /** Lamplight, and the warmth of occupied places. */
  G: Float32Array;
  W: Float32Array;
  /** For water: the pixel it mirrors, and how far away that is. */
  SRC: Int32Array;
  RD: Uint8Array;
  z: number;
  far: number;
  owner: number;
  high: number;
  put: (x: number, y: number, m: number, face: Face, tone?: number) => void;
  at: (y: number, far?: number | null) => void;
  box: (x: number, y: number, w: number, h: number, m: number, f: Face, t?: number) => void;
  line: (x: number, y: number, X: number, Y: number, m: number, f: Face, t?: number) => void;
  tone: (x: number, y: number, d: number) => void;
  shade: (x: number, y: number, rx: number, ry: number, k: number) => void;
  lamp: (x: number, y: number, r: number, k: number) => void;
  hearth: (x: number, y: number, r: number, k: number) => void;
}

/** One moment in the course of a day: `e` is hours of sun left, or hours into the dark below zero. */
export interface LightKey {
  e: number;
  sky: RGB[];
  dir: RGB;
  amb: RGB;
  side: RGB;
  haze: RGB;
  deep: RGB;
  shoal: RGB;
  cloud: RGB[];
  lamps: number;
}

export interface Light extends LightKey {
  f: number;
  night: number;
  moon: boolean;
  wet: boolean;
  weather: Weather;
  snow: boolean;
  fog: number;
  isDay: boolean;
  morning: boolean;
  dx: number;
  dy: number;
  dz: number;
  sunX: number;
  sunY: number;
  moonX: number;
  moonY: number;
  line: number;
  day: number;
  valley: number;
}

export type Put = Sheet['put'];
/** A sheet with what stands on it: across, foot, half-width and height of each thing that throws a shadow. */
export type Ground = Sheet & {
  casts: Point[];
  /** Conifers nearer than this hold snow only on their boughs, which suits trees seen close. 300 when left out. */
  snowy?: number;
};

/** The places on Home. Four of them hold something that can be counted. */
export type Counted = 'projects' | 'sessions' | 'jobs' | 'inbox';
export type Place = Counted | 'today';
/** Null when a total can't be read, which is never drawn as none. */
export type Totals = Record<Counted, number | null>;
export type Counts = Record<Counted, number>;
/** How far each place has answered the pointer, 0 to 1. */
export type Warmth = Record<Place, number>;

/** Home's land: where smoke rises, how near the water is to a shore, and what is worked out on first pointing at a place. */
export type Survey = Ground & {
  smokes: Point[];
  near: Uint8Array;
  paths: Partial<Record<Counted, Point[]>>;
  summit?: [x: number, y: number, sunny: boolean][];
};

/** A line of ridges: each crest is across, back and up, with how steeply it falls to either side. */
export interface Range {
  name: string;
  base: number;
  tilt: number;
  z: Point;
  far: Point;
  list: { p: Point[]; s: Point; k: number; g: number }[];
  /** Home's own: the glacier, the peak that stands for Today, and the pale far wall. */
  ice?: boolean;
  today?: boolean;
  pale?: boolean;
}
