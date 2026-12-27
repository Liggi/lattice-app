import { describe, expect, it } from 'vitest';
import { layOutLabels, type MeasuredLabel } from '../../src/web/chat/components/Home/label-layout';

const label = (place: MeasuredLabel['place'], at: number, top: number): MeasuredLabel =>
  ({ place, at, top, width: 100, height: 34, edge: { width: 90, height: 34 } });
const phone = { land: 1000, from: 300, width: 400, height: 800 };
const spotOf = (spots: ReturnType<typeof layOutLabels>, place: string) => spots.find((spot) => spot.place === place)!;

describe('names over the Home landscape', () => {
  it('shows a label in full when it fits, and sends the others to their nearest edge', () => {
    const spots = layOutLabels([label('sessions', 500, 400), label('projects', 200, 300), label('jobs', 860, 500)], phone);
    expect(spotOf(spots, 'sessions')).toMatchObject({ cut: false, left: 500, tip: 0 });
    expect(spotOf(spots, 'projects')).toMatchObject({ cut: true, west: true, edgeTop: 300 });
    expect(spotOf(spots, 'jobs')).toMatchObject({ cut: true, west: false, edgeTop: 500 });
  });

  it('keeps a label on the land, with its tip still over the place', () => {
    const [spot] = layOutLabels([label('inbox', 980, 300)], { ...phone, from: 600 });
    expect(spot).toMatchObject({ left: 942, tip: 38, cut: false });
  });

  it('moves crowded names up, so the lowest keeps its own height', () => {
    const spots = layOutLabels([label('inbox', 900, 380), label('jobs', 860, 400)], phone);
    expect(spotOf(spots, 'jobs').edgeTop).toBe(400);
    expect(spotOf(spots, 'inbox').edgeTop).toBe(400 - 10 - 34);
  });

  it('holds a name at the height it is given for as long as it waits', () => {
    const inbox = { ...label('inbox', 940, 300), edge: { width: 90, height: 34, top: 450 } };
    const spots = [0, 150, 300, 450, 580].map((from) => spotOf(layOutLabels([label('sessions', 500, 400), inbox], { ...phone, from }), 'inbox'));
    expect(spots.map(({ cut, edgeTop }) => [cut, edgeTop])).toEqual(spots.map(() => [true, 450]));
    expect(layOutLabels([inbox], { ...phone, from: 600 })[0].cut).toBe(false);
  });

  it('lowers a label in view until it clears a button over the picture', () => {
    const [spot] = layOutLabels([label('inbox', 640, 40)], phone, [{ left: 278, top: 0, right: 400, bottom: 60 }]);
    expect(spot).toMatchObject({ cut: false, down: 24 });
    expect(layOutLabels([label('inbox', 640, 70)], phone, [{ left: 278, top: 0, right: 400, bottom: 60 }])[0].down).toBe(0);
  });

  it('leaves the menu button clear', () => {
    const [spot] = layOutLabels([label('today', 200, 20)], phone, [{ left: 0, top: 0, right: 60, bottom: 60 }]);
    expect(spot.edgeTop).toBe(70);
  });
});
