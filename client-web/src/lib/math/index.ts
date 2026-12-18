import type * as React from 'react';

import { LRU } from '../lru';

/** Formulas longer than this are shown as source. */
export const MAX_MATH_LENGTH = 2000;
/** Formulas drawn per message; later ones are shown as source. */
export const MAX_FORMULAS_PER_MESSAGE = 50;

const CACHE_SIZE = 500;
/** `null` is a cached "cannot draw this", so a bad formula is not parsed again on every render. */
const cache = new LRU<string, React.ReactElement | null>(CACHE_SIZE);
let chunk: Promise<typeof import('./renderer')> | null = null;

const keyOf = (src: string, display: boolean) => `${display ? 'd' : 'i'}\u0000${src}`;

/** Starts loading the maths chunk (a no-op after the first call). */
export function loadMath(): Promise<typeof import('./renderer')> {
	chunk ??= import('./renderer');
	return chunk;
}

/** The cached element, `null` if the formula cannot be drawn, or undefined if it was not rendered yet. */
export function mathCached(src: string, display: boolean): React.ReactElement | null | undefined {
	return cache.get(keyOf(src, display));
}

/**
 * Renders a formula to MathML, loading the chunk on first use.
 *
 * @param src - LaTeX source.
 * @param display - Display (block) or inline maths.
 */
export async function renderMathAsync(src: string, display: boolean): Promise<React.ReactElement | null> {
	const key = keyOf(src, display);
	const hit = cache.get(key);
	if (hit !== undefined) return hit;
	const { renderMath } = await loadMath();
	const out = src.length > MAX_MATH_LENGTH ? null : renderMath(src, display);
	cache.set(key, out);
	return out;
}

/** Empties the cache (tests). */
export function clearMathCache(): void {
	cache.clear();
}
