/**
 * Everybody there is to be. The first thirteen are drawn one by one in
 * `Crew/portrait.ts` and are only numbers here. The rest are put together from
 * what is listed below, by `Crew/folk.ts` and `Crew/clothing.ts`. A person
 * keeps their number for good, so a line here is never taken out, moved or
 * made into somebody else, and new people go at the end.
 */
export type Skin = 'pale' | 'fair' | 'olive' | 'tan' | 'brown' | 'umber' | 'deep';
export type Tint = 'black' | 'brown' | 'auburn' | 'ginger' | 'blonde' | 'grey' | 'white' | 'blue' | 'pink' | 'green' | 'purple';
export type Cloth = 'rain' | 'teal' | 'red' | 'moss' | 'violet' | 'sky' | 'mustard' | 'navy' | 'cream' | 'rose' | 'coal' | 'sand' | 'leaf' | 'white' | 'plum';
export type Hair = 'crop' | 'bald' | 'afro' | 'long' | 'bob' | 'bun' | 'pony' | 'braids' | 'mohawk' | 'mop' | 'spikes' | 'quiff' | 'flat' | 'dreads' | 'puffs' | 'spacebuns' | 'waves' | 'monk' | 'bowl' | 'plait' | 'sweep' | 'topknot' | 'beehive' | 'windswept' | 'curtain' | 'triangle' | 'mullet' | 'sidebuns' | 'twists' | 'rolls' | 'crownbraid' | 'highpony';
export type Hat = 'hijab' | 'turban' | 'straw' | 'cowboy' | 'topper' | 'fez' | 'beanie' | 'headband' | 'bandana' | 'hood' | 'cap' | 'backcap' | 'souwester' | 'flowers' | 'muffs' | 'phones' | 'aviator' | 'pointed' | 'sunhat' | 'captain' | 'toque' | 'headscarf' | 'ushanka' | 'boater' | 'bowler' | 'visor' | 'tam' | 'tricorn' | 'bucket' | 'bonnet' | 'feathered' | 'mortarboard' | 'circlet' | 'ears' | 'sleepcap' | 'horned' | 'propeller' | 'veil' | 'garrison' | 'mask';
export type Coat = 'jumper' | 'stripes' | 'hoodie' | 'dungarees' | 'dress' | 'robe' | 'poncho' | 'suit' | 'labcoat' | 'puffer' | 'cape' | 'apron' | 'waistcoat' | 'wrap' | 'trench' | 'shawl' | 'jumpsuit' | 'tunic' | 'cardigan' | 'sash';
export type Beard = 'stubble' | 'moustache' | 'handlebar' | 'goatee' | 'full' | 'long';
export type Glasses = 'round' | 'square' | 'dark' | 'half' | 'big' | 'patch' | 'monocle' | 'cat';
export type Mark = 'freckles' | 'blush' | 'scar' | 'lines' | 'dots' | 'vitiligo' | 'brows' | 'lips' | 'hoops';
export type Extra = 'scarf' | 'bow' | 'beads' | 'satchel' | 'backpack' | 'flower' | 'camera' | 'pendant';

export interface Figure {
  hair: Hair; tint: Tint; skin: Skin;
  coat: Coat; cloth: Cloth; under: Cloth; trim: Cloth;
  hat?: Hat; hatCloth?: Cloth; beard?: Beard; glasses?: Glasses; mark?: Mark; extra?: Extra;
  /** How much wider they are than most, in pixels a side, and how much taller. */
  build?: -1 | 1 | 2; height?: -2 | -1 | 1 | 2;
}

/** How many there were at first. A client or a server from before there were more knows only these. */
export const ORIGINALS = 13;

type More = Omit<Figure, 'hair' | 'tint' | 'skin' | 'coat' | 'cloth' | 'under' | 'trim'>;
const one = (hair: Hair, tint: Tint, skin: Skin, coat: Coat, cloth: Cloth, under: Cloth, trim: Cloth, more: More = {}): Figure => ({ hair, tint, skin, coat, cloth, under, trim, ...more });
const wears = (hat: Hat, hatCloth: Cloth, more: More = {}): More => ({ hat, hatCloth, ...more });

export const FIGURES: readonly Figure[] = [
  one('afro', 'black', 'umber', 'dungarees', 'mustard', 'white', 'coal', { mark: 'hoops' }),
  one('monk', 'white', 'fair', 'cardigan', 'moss', 'cream', 'mustard', { beard: 'long', glasses: 'half', height: -2 }),
  one('long', 'black', 'olive', 'wrap', 'red', 'cream', 'mustard', { mark: 'lips', height: 1 }),
  one('crop', 'black', 'deep', 'suit', 'cream', 'navy', 'red', wears('topper', 'plum', { beard: 'goatee', height: 1 })),
  one('mohawk', 'pink', 'pale', 'jumpsuit', 'coal', 'coal', 'leaf', { mark: 'dots' }),
  one('crop', 'black', 'tan', 'robe', 'sky', 'cream', 'mustard', wears('hijab', 'rose')),
  one('bald', 'ginger', 'pale', 'waistcoat', 'rain', 'white', 'coal', { beard: 'full', build: 2, height: 1 }),
  one('puffs', 'brown', 'brown', 'dress', 'violet', 'white', 'mustard', { height: -2, mark: 'blush' }),
  one('crop', 'grey', 'fair', 'trench', 'sand', 'cream', 'red', wears('bowler', 'coal', { beard: 'moustache', glasses: 'monocle' })),
  one('dreads', 'black', 'deep', 'poncho', 'teal', 'cream', 'mustard', { beard: 'stubble', height: 2 }),
  one('spacebuns', 'blue', 'pale', 'hoodie', 'rose', 'white', 'sky', { glasses: 'big' }),
  one('crop', 'black', 'brown', 'tunic', 'white', 'cream', 'rain', wears('turban', 'rain', { beard: 'full' })),
  one('quiff', 'blonde', 'fair', 'stripes', 'navy', 'white', 'red', { glasses: 'dark', height: 1 }),
  one('beehive', 'purple', 'olive', 'suit', 'leaf', 'cream', 'plum', { glasses: 'cat', mark: 'lips' }),
  one('braids', 'ginger', 'pale', 'apron', 'cream', 'sky', 'red', wears('straw', 'mustard', { mark: 'freckles' })),
  one('flat', 'black', 'umber', 'puffer', 'red', 'white', 'cream', { build: 1, mark: 'brows' }),
  one('bob', 'white', 'pale', 'shawl', 'plum', 'navy', 'cream', { glasses: 'round', mark: 'lines', height: -2 }),
  one('crop', 'brown', 'tan', 'waistcoat', 'sand', 'red', 'mustard', wears('cowboy', 'sand', { beard: 'handlebar', height: 1 })),
  one('spikes', 'green', 'olive', 'jumper', 'violet', 'coal', 'leaf', { mark: 'scar' }),
  one('waves', 'auburn', 'fair', 'cape', 'moss', 'cream', 'mustard', { mark: 'freckles', height: 1 }),
  one('crop', 'black', 'fair', 'labcoat', 'white', 'sky', 'coal', { glasses: 'square' }),
  one('crop', 'blonde', 'pale', 'puffer', 'sky', 'white', 'rain', wears('ushanka', 'sand', { mark: 'blush', build: 1 })),
  one('topknot', 'black', 'olive', 'robe', 'coal', 'white', 'red', { beard: 'goatee', build: 1 }),
  one('mop', 'ginger', 'fair', 'stripes', 'moss', 'cream', 'coal', { mark: 'freckles', height: -2 }),
  one('plait', 'black', 'brown', 'sash', 'rose', 'plum', 'mustard', { mark: 'lips' }),
  one('crop', 'black', 'umber', 'jumper', 'cream', 'cream', 'teal', wears('fez', 'red', { glasses: 'round', beard: 'moustache' })),
  one('sweep', 'blue', 'umber', 'trench', 'navy', 'coal', 'sky', { mark: 'hoops', height: 1 }),
  one('bun', 'grey', 'tan', 'cardigan', 'red', 'white', 'cream', { glasses: 'cat', mark: 'lines', extra: 'beads' }),
  one('crop', 'white', 'fair', 'suit', 'navy', 'white', 'mustard', wears('captain', 'white', { beard: 'full' })),
  one('windswept', 'auburn', 'brown', 'cape', 'red', 'navy', 'mustard', { glasses: 'patch' }),
  one('long', 'blonde', 'pale', 'dungarees', 'sky', 'rose', 'white', wears('flowers', 'rose')),
  one('bowl', 'brown', 'olive', 'poncho', 'rain', 'cream', 'moss', { mark: 'blush', height: -1 }),
  one('crop', 'black', 'deep', 'apron', 'white', 'white', 'red', wears('toque', 'white', { build: 2, beard: 'moustache' })),
  one('curtain', 'brown', 'pale', 'wrap', 'teal', 'white', 'plum', { mark: 'brows', height: 2 }),
  one('triangle', 'ginger', 'brown', 'shawl', 'mustard', 'plum', 'teal', { glasses: 'big', build: 1 }),
  one('crop', 'purple', 'fair', 'robe', 'plum', 'violet', 'mustard', wears('pointed', 'violet', { glasses: 'half', height: -1 })),
  one('crop', 'brown', 'tan', 'hoodie', 'leaf', 'white', 'coal', wears('cap', 'navy', { beard: 'stubble' })),
  one('pony', 'pink', 'umber', 'jumpsuit', 'teal', 'white', 'rose', { glasses: 'dark' }),
  one('monk', 'black', 'tan', 'jumper', 'rain', 'cream', 'navy', { beard: 'handlebar', build: 2, height: -1 }),
  one('crop', 'brown', 'deep', 'dress', 'mustard', 'red', 'white', wears('headscarf', 'red', { mark: 'dots' })),
  one('braids', 'black', 'olive', 'tunic', 'teal', 'cream', 'red', wears('headband', 'red', { extra: 'beads' })),
  one('quiff', 'black', 'brown', 'jumpsuit', 'mustard', 'white', 'navy', { beard: 'full' }),
  one('crop', 'grey', 'umber', 'trench', 'mustard', 'cream', 'coal', wears('souwester', 'mustard', { beard: 'long' })),
  one('bob', 'pink', 'fair', 'labcoat', 'white', 'violet', 'rose', { glasses: 'round' }),
  one('crop', 'auburn', 'pale', 'puffer', 'moss', 'white', 'cream', wears('beanie', 'rain', { beard: 'full', glasses: 'square' })),
  one('flat', 'white', 'deep', 'poncho', 'violet', 'cream', 'leaf', { beard: 'goatee' }),
  one('waves', 'black', 'tan', 'dress', 'red', 'red', 'cream', wears('sunhat', 'cream', { mark: 'lips' })),
  one('spikes', 'black', 'fair', 'waistcoat', 'navy', 'leaf', 'red', wears('phones', 'rain', { height: -1 })),
  one('bald', 'black', 'deep', 'robe', 'rain', 'mustard', 'red', { mark: 'lines', height: 1, extra: 'beads' }),
  one('spacebuns', 'black', 'umber', 'sash', 'leaf', 'violet', 'cream', { mark: 'vitiligo' }),
  one('long', 'grey', 'pale', 'cape', 'coal', 'plum', 'white', { beard: 'long', height: 2 }),
  one('crop', 'black', 'olive', 'stripes', 'red', 'white', 'coal', wears('tam', 'coal', { beard: 'goatee', extra: 'scarf' })),
  one('puffs', 'pink', 'pale', 'dungarees', 'leaf', 'mustard', 'white', { mark: 'freckles' }),
  one('dreads', 'blonde', 'tan', 'hoodie', 'navy', 'white', 'mustard', wears('visor', 'leaf', {})),
  one('crop', 'black', 'brown', 'suit', 'plum', 'rose', 'mustard', wears('turban', 'teal', { beard: 'long', glasses: 'dark' })),
  one('mohawk', 'green', 'deep', 'waistcoat', 'red', 'coal', 'white', { mark: 'hoops', build: 1 }),
  one('bun', 'pink', 'fair', 'jumper', 'leaf', 'cream', 'navy', { mark: 'blush', extra: 'satchel' }),
  one('crop', 'brown', 'pale', 'jumpsuit', 'sand', 'white', 'red', wears('aviator', 'sand', { extra: 'scarf' })),
  one('plait', 'white', 'olive', 'wrap', 'violet', 'white', 'coal', wears('tricorn', 'plum', { mark: 'scar' })),
  one('crop', 'black', 'deep', 'cardigan', 'mustard', 'navy', 'white', wears('boater', 'cream', { glasses: 'square' })),
  one('mop', 'black', 'brown', 'labcoat', 'white', 'rain', 'teal', { beard: 'stubble', build: 1 }),
  one('crop', 'black', 'pale', 'shawl', 'teal', 'coal', 'white', wears('hijab', 'coal', { glasses: 'round' })),
  one('beehive', 'ginger', 'umber', 'apron', 'rose', 'mustard', 'white', { mark: 'hoops', build: 1 }),
  one('windswept', 'blonde', 'tan', 'poncho', 'navy', 'cream', 'red', { beard: 'stubble', height: 1 }),
  one('crop', 'black', 'umber', 'hoodie', 'violet', 'coal', 'cream', wears('hood', 'violet', { mark: 'dots' })),
  one('plait', 'blonde', 'fair', 'tunic', 'moss', 'sand', 'mustard', { mark: 'brows', build: 1 }),
  one('crop', 'grey', 'olive', 'dungarees', 'navy', 'leaf', 'mustard', wears('straw', 'sand', { beard: 'moustache', mark: 'lines' })),
  one('curtain', 'blue', 'deep', 'dress', 'white', 'coal', 'sky', { glasses: 'cat' }),
  one('topknot', 'ginger', 'fair', 'apron', 'coal', 'moss', 'mustard', { beard: 'full', build: 1 }),
  one('crop', 'black', 'tan', 'puffer', 'plum', 'cream', 'mustard', wears('backcap', 'leaf', { mark: 'brows' })),
  one('bowl', 'pink', 'olive', 'suit', 'sky', 'white', 'rose', { glasses: 'big', height: -1 }),
  one('afro', 'grey', 'deep', 'trench', 'moss', 'mustard', 'coal', { beard: 'full', height: 1 }),
  one('bob', 'black', 'pale', 'jumpsuit', 'mustard', 'coal', 'coal', wears('muffs', 'red', {})),
  one('crop', 'brown', 'brown', 'cape', 'navy', 'cream', 'red', wears('cowboy', 'plum', { glasses: 'patch', beard: 'stubble' })),
  one('bob', 'purple', 'pale', 'stripes', 'rose', 'white', 'navy', wears('ears', 'violet', { mark: 'dots' })),
  one('mop', 'ginger', 'olive', 'tunic', 'navy', 'cream', 'rain', wears('propeller', 'red', { glasses: 'dark', height: 2 })),
  one('crop', 'white', 'brown', 'sash', 'teal', 'white', 'red', wears('headscarf', 'leaf', { mark: 'lines', height: -2 })),
  one('pony', 'black', 'fair', 'hoodie', 'red', 'white', 'white', { extra: 'backpack', height: -1 }),
  one('mullet', 'ginger', 'umber', 'labcoat', 'white', 'leaf', 'rain', { glasses: 'round', beard: 'goatee' }),
  one('crop', 'black', 'olive', 'wrap', 'coal', 'red', 'cream', wears('bucket', 'leaf', { beard: 'long', height: -1 })),
  one('spikes', 'pink', 'brown', 'cardigan', 'white', 'violet', 'teal', { glasses: 'square' }),
  one('long', 'auburn', 'deep', 'robe', 'mustard', 'red', 'plum', wears('headband', 'teal', { mark: 'hoops', height: 2 })),
  one('crop', 'blonde', 'fair', 'jumper', 'red', 'white', 'white', wears('beanie', 'white', { mark: 'freckles', extra: 'scarf' })),
  one('dreads', 'purple', 'brown', 'waistcoat', 'moss', 'cream', 'mustard', { glasses: 'round' }),
  one('long', 'black', 'umber', 'dress', 'teal', 'cream', 'rain', wears('circlet', 'mustard', { mark: 'hoops', height: 1 })),
  one('crop', 'grey', 'pale', 'suit', 'coal', 'white', 'rose', wears('garrison', 'navy', { beard: 'moustache', extra: 'bow' })),
  one('braids', 'blue', 'deep', 'puffer', 'cream', 'white', 'rose', { mark: 'blush' }),
  one('crop', 'grey', 'tan', 'cardigan', 'navy', 'mustard', 'cream', wears('fez', 'moss', { beard: 'full', build: 1 })),
  one('crop', 'blue', 'pale', 'trench', 'plum', 'white', 'mustard', wears('feathered', 'moss', { glasses: 'round', height: 1 })),
  one('crop', 'black', 'fair', 'shawl', 'violet', 'cream', 'moss', wears('pointed', 'moss', { mark: 'freckles', extra: 'satchel' })),
  one('sweep', 'pink', 'tan', 'stripes', 'teal', 'coal', 'cream', { mark: 'lips' }),
  one('crop', 'brown', 'brown', 'apron', 'sand', 'navy', 'cream', wears('bandana', 'red', { beard: 'stubble', build: 2 })),
  one('rolls', 'green', 'deep', 'cape', 'mustard', 'teal', 'red', { glasses: 'half' }),
  one('crop', 'white', 'umber', 'waistcoat', 'plum', 'cream', 'sky', wears('boater', 'mustard', { beard: 'handlebar' })),
  one('highpony', 'white', 'fair', 'dress', 'rose', 'white', 'violet', { mark: 'blush', extra: 'beads', build: 1 }),
  one('bald', 'grey', 'olive', 'poncho', 'sand', 'white', 'teal', wears('mask', 'teal', { glasses: 'dark', beard: 'goatee' })),
  one('crop', 'purple', 'deep', 'jumpsuit', 'white', 'violet', 'leaf', wears('phones', 'leaf', {})),
  one('crop', 'grey', 'umber', 'wrap', 'moss', 'mustard', 'cream', wears('veil', 'white', { mark: 'vitiligo', glasses: 'round' })),
  one('crop', 'black', 'brown', 'puffer', 'teal', 'cream', 'mustard', wears('bonnet', 'cream', { mark: 'blush' })),
  one('curtain', 'blonde', 'tan', 'robe', 'white', 'sky', 'teal', wears('mortarboard', 'coal', { mark: 'freckles', height: 2 })),
  one('crownbraid', 'auburn', 'fair', 'cardigan', 'coal', 'mustard', 'red', { mark: 'dots', height: -2 }),
  one('crop', 'black', 'tan', 'tunic', 'red', 'mustard', 'mustard', wears('souwester', 'red', { beard: 'stubble', height: 1 })),
  one('crop', 'white', 'olive', 'dungarees', 'rain', 'navy', 'cream', wears('sleepcap', 'sky', { glasses: 'monocle', beard: 'moustache' })),
  one('curtain', 'black', 'umber', 'stripes', 'mustard', 'plum', 'white', wears('flowers', 'mustard', { mark: 'hoops' })),
  one('crop', 'auburn', 'fair', 'labcoat', 'white', 'red', 'navy', wears('aviator', 'coal', { beard: 'handlebar' })),
  one('triangle', 'white', 'brown', 'shawl', 'red', 'leaf', 'cream', { mark: 'scar' }),
  one('sidebuns', 'green', 'fair', 'jumper', 'coal', 'white', 'leaf', { glasses: 'big' }),
  one('crop', 'black', 'deep', 'trench', 'red', 'white', 'navy', wears('captain', 'navy', { mark: 'lips' })),
  one('braids', 'purple', 'brown', 'hoodie', 'mustard', 'coal', 'white', wears('horned', 'sand', { mark: 'brows', height: -1 })),
  one('waves', 'white', 'deep', 'suit', 'teal', 'mustard', 'cream', { mark: 'lines', extra: 'pendant' }),
  one('crop', 'black', 'pale', 'robe', 'moss', 'sand', 'cream', wears('hood', 'moss', { beard: 'full', build: 1 })),
  one('twists', 'blonde', 'brown', 'poncho', 'rose', 'coal', 'sky', { glasses: 'dark' }),
  one('crop', 'grey', 'fair', 'dungarees', 'plum', 'sky', 'mustard', wears('sunhat', 'violet', { glasses: 'half', build: 1 })),
  one('twists', 'white', 'umber', 'waistcoat', 'teal', 'rose', 'white', { mark: 'scar', height: 1 }),
  one('crop', 'black', 'olive', 'hoodie', 'cream', 'coal', 'red', wears('bandana', 'violet', { glasses: 'dark' })),
  one('bob', 'auburn', 'umber', 'tunic', 'violet', 'white', 'rose', wears('tam', 'rose', { glasses: 'round' })),
];
/** How many people there are to be. */
export const CAST = ORIGINALS + FIGURES.length;
/** Null for the thirteen, who are drawn by hand. */
export const figureOf = (who: number): Figure | null => FIGURES[who - ORIGINALS] ?? null;
/** Who to draw somebody as. One that this version has never heard of came from a newer one, and is who they were before there were more. */
export const drawnAs = ({ look, figure }: { look: number; figure?: number | null }): number => (figure != null && figure < CAST ? figure : look);

/** What each of the thirteen has nearest to the others' hair, hat and coat, to tell who would be mistaken for whom. */
const FIRST: readonly Pick<Figure, 'hair' | 'tint' | 'skin' | 'coat' | 'cloth' | 'hat' | 'hatCloth'>[] = ([
  ['crop', 'black', 'fair', 'rain', 'souwester', 'rain'], ['crop', 'black', 'tan', 'teal', 'beanie', 'teal'], ['plait', 'blonde', 'fair', 'red'], ['afro', 'black', 'brown', 'sky'],
  ['crop', 'black', 'fair', 'moss', 'sunhat', 'moss'], ['pony', 'ginger', 'fair', 'red'], ['bob', 'brown', 'tan', 'violet'], ['puffs', 'black', 'brown', 'moss'],
  ['plait', 'blonde', 'fair', 'rain'], ['bob', 'purple', 'fair', 'violet'], ['crop', 'blonde', 'brown', 'teal'], ['crop', 'black', 'fair', 'red', 'tam', 'red'], ['crop', 'ginger', 'tan', 'sky', 'cap', 'sky'],
] as [Hair, Tint, Skin, Cloth, Hat?, Cloth?][]).map(([hair, tint, skin, cloth, hat, hatCloth]) => ({ hair, tint, skin, coat: 'waistcoat', cloth, hat, hatCloth }));
/** One of the first thirteen in the same words as everybody else. */
export const firstAs = (who: number): Figure => ({ under: 'cream', trim: 'mustard', ...FIRST[who], coat: 'tunic' });
/** How easily two would be mistaken for one another. The shape of the head is what shows from furthest off, and its colour next. */
function alike(a: number, b: number): number {
  const [x, y] = [a, b].map((who) => figureOf(who) ?? FIRST[who]);
  return ((x.hat ?? x.hair) === (y.hat ?? y.hair) ? 6 : 0) + ((x.hatCloth ?? x.tint) === (y.hatCloth ?? y.tint) ? 2 : 0) + (x.cloth === y.cloth ? 2 : 0) + (x.skin === y.skin ? 1 : 0) + (x.coat === y.coat ? 1 : 0);
}

/** Somebody who has a face already: how many visits they have made, when the last began, and whether any was here. */
export interface Seen { who: number; visits: number; last: number; here: number }
/**
 * Whose face to give somebody new. Nobody else's, for as long as there is one
 * nobody has, and then the least like those who have been here. After that it
 * is one from outside this project: whoever has come back fewest times has the
 * face that is known least, and of those the one seen longest ago.
 */
export function faceFor(seen: readonly Seen[]): number {
  const everybody = Array.from({ length: CAST }, (_, who) => who), had = new Map<number, Omit<Seen, 'who'>>();
  for (const { who, visits, last, here } of seen) {
    const is = had.get(who);
    had.set(who, { visits: Math.max(visits, is?.visits ?? 0), last: Math.max(last, is?.last ?? 0), here: Math.max(here, is?.here ?? 0) });
  }
  const least = (from: readonly number[], by: (who: number) => number): number[] => { const low = Math.min(...from.map(by)); return from.filter((who) => by(who) === low); };
  const unused = everybody.filter((who) => !had.has(who)), here = [...had].filter(([, is]) => is.here).map(([who]) => who);
  if (unused.length) return least(unused, (who) => here.reduce((sum, other) => sum + alike(who, other) ** 2, 0))[0];
  const away = everybody.filter((who) => !had.get(who)!.here);
  return least(least(away.length ? away : everybody, (who) => had.get(who)!.visits), (who) => had.get(who)!.last)[0];
}
