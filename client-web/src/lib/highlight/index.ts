import { LRU } from '../lru';
import type { Token } from './types';

export type { Token, TokenKind } from './types';

/**
 * Entry point of the highlighter. This file is small and always bundled; the tokenizer itself (`./tokenizer`) is a
 * separate chunk that is only fetched once a code block with a language is on screen.
 */

const CACHE_SIZE = 500;
const cache = new LRU<string, Token[]>(CACHE_SIZE);
let chunk: Promise<typeof import('./tokenizer')> | null = null;

const keyOf = (lang: string, code: string) => `${lang.toLowerCase()}\u0000${code}`;

/** Starts loading the tokenizer chunk (a no-op after the first call) and resolves when it is ready. */
export function loadHighlighter(): Promise<typeof import('./tokenizer')> {
	chunk ??= import('./tokenizer');
	return chunk;
}

/** The cached result for this block, or undefined if it has not been highlighted yet. */
export function highlightCached(lang: string, code: string): Token[] | undefined {
	return cache.get(keyOf(lang, code));
}

/**
 * Highlights a block, loading the tokenizer chunk on first use. Results are cached per language and text, so
 * scrolling back to a message never tokenizes it again.
 *
 * @param lang - Fence label such as `go` or `py`.
 * @param code - Source text.
 */
export async function highlight(lang: string, code: string): Promise<Token[]> {
	const key = keyOf(lang, code);
	const hit = cache.get(key);
	if (hit) return hit;
	const { tokenize } = await loadHighlighter();
	const tokens = tokenize(lang, code);
	cache.set(key, tokens);
	return tokens;
}

/** Empties the cache (tests). */
export function clearHighlightCache(): void {
	cache.clear();
}
