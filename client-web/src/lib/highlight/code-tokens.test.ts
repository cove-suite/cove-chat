import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../index.css'), 'utf8');

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

/** Reads the `--code-*` values of the rule whose selector list contains [selector]. */
function tokensOf(selector: RegExp): Record<string, string> {
	for (const m of css.matchAll(/([^{}]+)\{([^{}]*--code-bg[^{}]*)\}/g)) {
		if (!selector.test(m[1])) continue;
		return Object.fromEntries([...m[2].matchAll(/--(code-[a-z]+):\s*(#[0-9a-f]{6})/g)].map((x) => [x[1], x[2]]));
	}
	throw new Error(`no code tokens for ${selector}`);
}

const NAMES = ['code-keyword', 'code-string', 'code-comment', 'code-number', 'code-type', 'code-function'];

describe.each([
	['dark (also the default and whisper mode)', /(^|\n)\s*\.dark/],
	['light', /(^|\n)\.light\s*$/],
])('code colours, %s', (_label, selector) => {
	const t = tokensOf(selector);
	it('defines every token', () => {
		for (const n of [...NAMES, 'code-bg']) expect(t[n], n).toMatch(/^#[0-9a-f]{6}$/);
	});
	it.each(NAMES)('%s has at least 4.5:1 contrast on the code background', (n) => {
		expect(contrast(t[n], t['code-bg']), `${n} ${t[n]} on ${t['code-bg']}`).toBeGreaterThanOrEqual(4.5);
	});
});
