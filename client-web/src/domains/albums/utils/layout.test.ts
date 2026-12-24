import { describe, expect, it } from 'vitest';

import { albumLayout, boxRadius } from './layout';

// Loaded by pattern, not imported: see test/own-folder.test.ts.
const files = import.meta.glob<{ width: number; ratios: number[]; boxes: number[][]; height: number }[]>(
	'../../../../../docs/album-layout-cases.json',
	{ eager: true, import: 'default' },
);
const cases = Object.values(files).flat();

const round = (n: number) => Math.round(n * 100) / 100;

describe('albumLayout', () => {
	it.each(cases)('$name', ({ width, ratios, boxes, height }) => {
		const got = albumLayout(width, ratios);
		expect(got.boxes.map((b) => [b.x, b.y, b.w, b.h].map(round))).toEqual(boxes);
		expect(round(got.height)).toBe(height);
	});

	it('counts an unknown shape as square', () => {
		expect(albumLayout(340, [undefined, 0])).toEqual(albumLayout(340, [1, 1]));
	});

	it('rounds only the outer corners', () => {
		const { boxes, height } = albumLayout(340, [1, 1]);
		expect(boxRadius(boxes[0], 340, height, 12)).toBe('12px 3px 3px 12px');
		expect(boxRadius(boxes[1], 340, height, 12)).toBe('3px 12px 12px 3px');
	});
});
