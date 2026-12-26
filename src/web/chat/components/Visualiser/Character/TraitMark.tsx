import { type JSX, useLayoutEffect, useRef } from 'react';
import type { Trait } from '@/types/character';

const INKS: Readonly<Record<string, string>> = {
  k: '#231631', w: '#fff8e6', c: '#e3cfa8', g: '#3fae6b', b: '#5cc3ea', B: '#2b7fb8', s: '#d9f4ff', r: '#e2553d', R: '#a5322f', y: '#ffc94d', Y: '#c9822b', n: '#a9b4c9', N: '#66708f', o: '#f0a45e', O: '#b8663c', d: '#6b3f34',
};
/** What each is known by: work ticked off, a closer look, the top reached, tools for the job, pieces that fit, a question, and a look in the mirror. None is a thing that says what somebody is doing. */
const DRAWN: Readonly<Record<Trait, readonly string[]>> = {
  meticulous: [
    '....kkkk....',
    '.kkkknnkkkk.',
    'kwwknnnnkwwk',
    'kwwkkkkkkwwk',
    'kwwwwwwwwggk',
    'kwwwwwwwggwk',
    'kwggwwwggwwk',
    'kwwggwggwwwk',
    'kwwwgggwwwwk',
    'kwwwwgwwwwwk',
    'kwwwwwwwwwwk',
    'kwNNNNNNNNwk',
    'kwwwwwwwwwwk',
    'kwNNNNNNwwwk',
    'kccccccccckk',
    '.kkkkkkkkkk.',
  ],
  observant: [
    '................',
    '...kkk....kkk...',
    '..kOOOk..kOOOk..',
    '..kOOOkkkkOOOk..',
    '..kyyyknnkyyyk..',
    '.kOOOOknnkOOOOk.',
    '.kOOOOkkkkOOOOk.',
    '.kOOOOOkkOOOOOk.',
    'kkkkkkkkkkkkkkkk',
    'kNbbbbNkkNbbbbNk',
    'kbsbbbBkkbsbbbBk',
    'kbbsbbBkkbbsbbBk',
    'kbbbbbBkkbbbbbBk',
    'kNbBBBNkkNbBBBNk',
    '.kNNNNk..kNNNNk.',
    '..kkkk....kkkk..',
  ],
  persistent: [
    '........kkkkk...',
    '........krrrrk..',
    '........krrrrrk.',
    '........krrrrk..',
    '........kkkkk...',
    '.......kkk......',
    '......kwwwk.....',
    '.....kwwwwwk....',
    '....kwwwwswnk...',
    '...kwwnwwsnnk...',
    '...knnnnwnnNNk..',
    '..knnnnnnnnNNNk.',
    '.knnnnnnnNNNNNk.',
    '.knnnnnnNNNNNNNk',
    'knnnnnnNNNNNNNNk',
    'kkkkkkkkkkkkkkkk',
  ],
  resourceful: [
    '..kkk...........',
    '.kn.kk....kkk...',
    '.knk.nk..krrrk..',
    '.knnnnk..krrrk..',
    '..kknnk..kkykk..',
    '...knnk...kyk...',
    'kkkkkkkkkkkkkkkk',
    'krrrrrrrrrrrrrrk',
    'krRRRRRRRRRRRRrk',
    'kkkkkkkyykkkkkkk',
    'krrrrrkyykrrrrrk',
    'krrrrrrkkrrrrrrk',
    'krrrrrrrrrrrrrrk',
    'krrrrrrrrrrrrrrk',
    'kRRRRRRRRRRRRRRk',
    'kkkkkkkkkkkkkkkk',
  ],
  collaborative: [
    '................',
    '...kkkk.........',
    '...kbbk.........',
    'kkkkbbkkkkkkkkk.',
    'kbbbbbbbkyyyyyyk',
    'kbsbbbbbkyywwyyk',
    'kbbbbbkkkkkyyyyk',
    'kbbbbbbbbbkyyykk',
    'kbbbbbbbbbkyyyyk',
    'kbbbbbkkkkkyyyyk',
    'kbbbbbbbkyyyyyyk',
    'kbbbbbbbkyyyyyyk',
    'kBBBBBBBkYYYYYYk',
    'kkkkkkkkkkyykkkk',
    '.........kYYk...',
    '.........kkkk...',
  ],
  inquisitive: [
    '..kkkkkkkkkk..',
    '.kyyyyyyyyyyk.',
    'kyyywwwwwyyyyk',
    'kyywwkkkwwyyyk',
    'kyywkyyykwyyyk',
    'kyyykyyykyyyyk',
    'kyyyyyykkyyyyk',
    'kyyyyykkyyyyyk',
    'kyyyyykyyyyyyk',
    'kyyyyyyyyyyyyk',
    'kyyyyykyyyyyyk',
    'kYYYYYkYYYYYYk',
    '.kkYYYYYYYYkk.',
    '..kYYkkkkkk...',
    '..kYk.........',
    '..kk..........',
  ],
  'self-critical': [
    '..kkkkkkkk..',
    '.kyyyyyyyyk.',
    'kyybbbbbbyyk',
    'kybbddddbsyk',
    'kybddddddbyk',
    'kybdokokdbyk',
    'kysdokokdbyk',
    'kybbooooBByk',
    'kYYbbooBBYYk',
    '.kYYYYYYYYk.',
    '..kkkYYkkk..',
    '....kyYk....',
    '....kyYk....',
    '....kyYk....',
    '...kyyYYk...',
    '...kkkkkk...',
  ],
};

/** The small drawing beside a trait's name, on the same pixel grid as the faces. */
export function TraitMark({ trait }: { trait: Trait }): JSX.Element {
  const drawn = DRAWN[trait], width = drawn[0].length, height = drawn.length;
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ink = canvas.current!.getContext('2d')!;
    ink.clearRect(0, 0, width, height);
    drawn.forEach((row, y) => [...row].forEach((each, x) => {
      if (each === '.') return;
      ink.fillStyle = INKS[each];
      ink.fillRect(x, y, 1, 1);
    }));
  }, [drawn, width, height]);
  return <canvas ref={canvas} className="trait-mark" data-trait={trait} aria-hidden width={width} height={height} style={{ width: width * 2, height: height * 2 }} />;
}
