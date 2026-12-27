import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hslTripletToRgb, relativeLuminance, type Rgb } from '../utils/color';
import { COVE_TOKENS } from './builtin-themes';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

/** The share set for a mode in index.css. */
function share(mode: 'dark' | 'light', name: 'edge' | 'raised'): number {
	const block = [...css.matchAll(/([^{}]*)\{([^{}]*--bar-edge-mix:[^{}]*)\}/g)].find((m) => m[1].includes('.whisper-mode') === (mode === 'dark'))![2];
	return Number(new RegExp(`--bar-${name}-mix: (\\d+)%`).exec(block)![1]) / 100;
}
const mix = (over: number, surface: Rgb, p: number) => surface.map((v) => over * p + v * (1 - p)) as Rgb;
const ratio = (a: Rgb, b: Rgb) => {
	const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

describe.each(['light', 'dark'] as const)('message box edge and raised list (%s)', (mode) => {
	const t = COVE_TOKENS[mode];
	const bar = hslTripletToRgb(t.secondary);
	const edge = mix(0, bar, share(mode, 'edge'));
	const raised = mix(hslTripletToRgb('0 0% 100%')[0], bar, share(mode, 'raised'));

	it('the edge is darker than the bar and the list, and the list is lighter than the bar', () => {
		expect(relativeLuminance(edge)).toBeLessThan(relativeLuminance(bar));
		expect(relativeLuminance(raised)).toBeGreaterThan(relativeLuminance(bar));
		expect(ratio(edge, bar)).toBeGreaterThanOrEqual(1.2);
		expect(ratio(edge, raised)).toBeGreaterThanOrEqual(1.3);
		expect(ratio(raised, bar)).toBeGreaterThanOrEqual(1.05);
	});

	it('the command names and descriptions stay readable on the list', () => {
		expect(ratio(hslTripletToRgb(t.foreground), raised)).toBeGreaterThanOrEqual(7);
		expect(ratio(hslTripletToRgb(t['muted-foreground']), raised)).toBeGreaterThanOrEqual(4.5);
	});
});
