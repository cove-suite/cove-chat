/** Files per row by count, pictures and videos only. */
const ROWS: Record<number, number[]> = {
	1: [1],
	2: [2],
	3: [1, 2],
	4: [1, 3],
	5: [2, 3],
	6: [3, 3],
	7: [2, 2, 3],
	8: [2, 3, 3],
	9: [3, 3, 3],
	10: [3, 3, 4],
};

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

/**
 * Where each picture of a group goes in a grid `width` wide. Rows fill the width; a row's height comes from the shapes
 * of its pictures, kept between bounds, and a picture is cropped to fill its box. An unknown shape counts as square.
 * Shared cases: docs/album-layout-cases.json.
 */
export function albumLayout(width: number, ratios: (number | undefined)[], gap = 3): { boxes: Box[]; height: number } {
	const boxes: Box[] = [];
	let y = 0;
	let i = 0;
	for (const count of ROWS[Math.min(10, ratios.length)] ?? []) {
		const row = ratios.slice(i, i + count).map((r) => (r && Number.isFinite(r) && r > 0 ? r : 1));
		const sum = row.reduce((a, b) => a + b, 0);
		const free = width - gap * (row.length - 1);
		const h = Math.min(Math.max(free / sum, 0.24 * width), (row.length === 1 ? 0.52 : 0.42) * width);
		let x = 0;
		for (const r of row) {
			const w = (free * r) / sum;
			boxes.push({ x, y, w, h });
			x += w + gap;
		}
		y += h + gap;
		i += count;
	}
	return { boxes, height: Math.max(0, y - gap) };
}

/** The corner radii of one box: the grid's outer corners follow `outer`, the inner ones `inner`. */
export function boxRadius(box: Box, width: number, height: number, outer: number, inner = 3): string {
	const at = (edgeX: boolean, edgeY: boolean) => (edgeX && edgeY ? outer : inner);
	const left = box.x < 0.5;
	const right = box.x + box.w > width - 0.5;
	const top = box.y < 0.5;
	const bottom = box.y + box.h > height - 0.5;
	return `${at(left, top)}px ${at(right, top)}px ${at(right, bottom)}px ${at(left, bottom)}px`;
}
