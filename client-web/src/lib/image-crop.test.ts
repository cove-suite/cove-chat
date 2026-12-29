import { describe, expect, it } from 'vitest';
import { cropTransform, turnedSize } from './image-crop';

const image = { width: 300, height: 150, naturalWidth: 1200, naturalHeight: 600 };
/** Where a point of the shown picture lands in the saved one. */
const at = (t: ReturnType<typeof cropTransform>, x: number, y: number) => [x * t.scale + t.x, y * t.scale + t.y];

describe('cropTransform', () => {
	it('keeps the whole picture at full size', () => {
		const t = cropTransform({ x: 0, y: 0, width: 300, height: 150 }, image, 1);
		expect([t.width, t.height]).toEqual([1200, 600]);
		expect(at(t, 300, 150)).toEqual([1200, 600]);
	});

	it('puts the corner of an off-centre crop at the origin', () => {
		const t = cropTransform({ x: 200, y: 50, width: 100, height: 100 }, image, 1);
		expect([t.width, t.height]).toEqual([400, 400]);
		expect(at(t, 200, 50)).toEqual([0, 0]);
	});

	it('zooms from the centre of the picture, not of the crop', () => {
		// With zoom 2 the point (225, 100) is shown at (300, 125).
		const t = cropTransform({ x: 200, y: 50, width: 100, height: 100 }, image, 2);
		expect(at(t, 225, 100)).toEqual([400, 300]);
	});

	it('keeps the shape of a very small crop', () => {
		const t = cropTransform({ x: 0, y: 0, width: 20, height: 10 }, image, 1);
		expect([t.width, t.height]).toEqual([200, 100]);
	});
});

it('swaps the sides on a quarter turn', () => {
	expect(turnedSize(300, 150, 90)).toEqual({ width: 150, height: 300 });
	expect(turnedSize(300, 150, 180)).toEqual({ width: 300, height: 150 });
});
