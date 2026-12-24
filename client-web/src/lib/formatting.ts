/**
 * What the formatting toolbar and shortcuts do to the composer's text: put marks around the selection, or take them off
 * when the whole selection already has them. The text stays plain source; `parseInline` decides what counts as a mark.
 */
import { parseInline } from './markdown';

export type Mark = 'bold' | 'italic' | 'underline' | 'strike' | 'spoiler' | 'code' | 'link' | 'quote';
type Inline = Exclude<Mark, 'link' | 'quote'>;

export interface Edit {
	value: string;
	start: number;
	end: number;
}

/** The first one is written; all are recognised. */
const DELIMS: Record<Inline, string[]> = { bold: ['**', '__'], italic: ['_', '*'], underline: ['++'], strike: ['~~'], spoiler: ['||'], code: ['`'] };
/** These marks only work at the edge of a word, so the selection grows to whole words. */
const WHOLE_WORDS: Mark[] = ['italic', 'underline', 'spoiler'];
const WORD = /[\p{L}\p{M}\p{N}\u200c]/u;
const isWord = (c: string | undefined) => !!c && WORD.test(c);
const LINK = /\[([^\]\n]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g;

interface Span {
	/** Where the opening mark starts. */
	open: number;
	/** Where the closing mark starts. */
	close: number;
	length: number;
}

const lineStart = (v: string, at: number) => v.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (v: string, at: number) => {
	const i = v.indexOf('\n', at);
	return i === -1 ? v.length : i;
};

/** The innermost mark of this kind that holds all of `start..end`. */
function findSpan(v: string, start: number, end: number, mark: Inline): Span | null {
	const from = lineStart(v, start);
	const to = lineEnd(v, start);
	for (const d of DELIMS[mark]) {
		const n = d.length;
		for (let open = start; open >= from; open--) {
			if (!v.startsWith(d, open) || v[open - 1] === d[0]) continue;
			if ((d === '_' || d === '++' || d === '||') && isWord(v[open - 1])) continue;
			for (let close = Math.max(open + n + 1, end - n); close + n <= to; close++) {
				if (!v.startsWith(d, close) || v[close + n] === d[0]) continue;
				if ((d === '_' || d === '++' || d === '||') && isWord(v[close + n])) continue;
				const nodes = parseInline(v.slice(open, close + n));
				if (nodes.length === 1 && nodes[0].type === mark) return { open, close, length: n };
			}
		}
	}
	return null;
}

/** The selected part of every line it touches, without the spaces at the ends and a quote's `>`. */
function segments(v: string, start: number, end: number): [number, number][] {
	const out: [number, number][] = [];
	for (let from = lineStart(v, start); from < end; from = lineEnd(v, from) + 1) {
		const quote = /^ {0,3}> ?/.exec(v.slice(from, lineEnd(v, from)))?.[0].length ?? 0;
		let s = Math.max(start, from + quote);
		let e = Math.min(end, lineEnd(v, from));
		while (s < e && /\s/.test(v[s])) s++;
		while (e > s && /\s/.test(v[e - 1])) e--;
		if (s < e) out.push([s, e]);
	}
	return out;
}

function quoteLines(v: string, start: number, end: number): { from: number; to: number; lines: string[] } {
	const from = lineStart(v, start);
	const to = lineEnd(v, Math.max(start, end - 1));
	return { from, to, lines: v.slice(from, to).split('\n') };
}

const quoted = (line: string) => /^ {0,3}>/.test(line);

function findLink(v: string, start: number, end: number): { from: number; to: number; label: string } | null {
	for (const m of v.matchAll(LINK)) {
		const from = m.index;
		const to = from + m[0].length;
		if (start >= from && end <= to) return { from, to, label: m[1] };
	}
	return null;
}

const fenced = (v: string, start: number, end: number) => {
	const from = lineStart(v, start);
	const to = lineEnd(v, Math.max(start, end - 1));
	const before = v.slice(lineStart(v, Math.max(0, from - 1)), Math.max(0, from - 1));
	const after = v.slice(to + 1, lineEnd(v, to + 1));
	return from > 0 && before.startsWith('```') && after === '```' ? { from, to, before: before.length + 1 } : null;
};

/** Whether all of the selection has the mark, which makes pressing it again take it off. */
export function hasMark(v: string, start: number, end: number, mark: Mark): boolean {
	if (start >= end) return false;
	if (mark === 'quote') return quoteLines(v, start, end).lines.every(quoted);
	if (mark === 'link') return !!findLink(v, start, end);
	if (mark === 'code' && fenced(v, start, end)) return true;
	const segs = segments(v, start, end);
	return segs.length > 0 && segs.every(([s, e]) => !!findSpan(v, s, e, mark));
}

/** Takes the marks of one kind off around `s..e`, and returns where that text is now. */
function unwrap(v: string, s: number, e: number, span: Span): Edit {
	const { open, close, length } = span;
	const value = v.slice(0, open) + v.slice(open + length, close) + v.slice(close + length);
	const move = (at: number) => (at <= open ? at : at <= close ? Math.max(open, at - length) : Math.max(close - length, at - 2 * length));
	return { value, start: move(s), end: move(e) };
}

function wrap(v: string, s: number, e: number, mark: Inline): Edit {
	// Marks of the same kind that reach into the selection are merged into the new one.
	s = findSpan(v, s, s + 1, mark)?.open ?? s;
	const last = findSpan(v, e - 1, e, mark);
	if (last) e = last.close + last.length;
	for (let p = s; p < e; p++) {
		const span = findSpan(v, p, p + 1, mark);
		if (!span || span.open < s || span.close + span.length > e) continue;
		v = v.slice(0, span.open) + v.slice(span.open + span.length, span.close) + v.slice(span.close + span.length);
		e -= 2 * span.length;
		p = s - 1;
	}
	if (WHOLE_WORDS.includes(mark)) {
		while (isWord(v[s - 1]) && isWord(v[s])) s--;
		while (isWord(v[e]) && isWord(v[e - 1])) e++;
	}
	const d = DELIMS[mark][0];
	return { value: v.slice(0, s) + d + v.slice(s, e) + d + v.slice(e), start: s + d.length, end: e + d.length };
}

/** Presses a button of the toolbar. `href` is the address of a new link. */
export function toggleMark(v: string, start: number, end: number, mark: Mark, href = ''): Edit {
	const unchanged = { value: v, start, end };
	if (start >= end) return unchanged;
	const on = hasMark(v, start, end, mark);

	if (mark === 'quote') {
		const { from, to, lines } = quoteLines(v, start, end);
		const next = lines.map((l) => (on ? l.replace(/^ {0,3}> ?/, '') : quoted(l) ? l : `> ${l}`)).join('\n');
		return { value: v.slice(0, from) + next + v.slice(to), start: from, end: from + next.length };
	}
	if (mark === 'link') {
		const link = findLink(v, start, end);
		if (link) return { value: v.slice(0, link.from) + link.label + v.slice(link.to), start: link.from, end: link.from + link.label.length };
		const [seg] = segments(v, start, end);
		if (!seg || !href) return unchanged;
		const [s, e] = seg;
		const target = href.replace(/\(/g, '%28').replace(/\)/g, '%29');
		return { value: `${v.slice(0, s)}[${v.slice(s, e)}](${target})${v.slice(e)}`, start: s + 1, end: e + 1 };
	}
	if (mark === 'code') {
		const block = fenced(v, start, end);
		if (block) {
			const value = v.slice(0, block.from - block.before) + v.slice(block.from, block.to) + v.slice(lineEnd(v, block.to + 1));
			return { value, start: start - block.before, end: end - block.before };
		}
		if (!on && v.slice(start, end).includes('\n')) {
			const { from, to } = quoteLines(v, start, end);
			return { value: `${v.slice(0, from)}\`\`\`\n${v.slice(from, to)}\n\`\`\`${v.slice(to)}`, start: from + 4, end: to + 4 };
		}
	}

	// Last line first, so the places of the lines before it stay right.
	let value = v;
	let first = start;
	let last = -1;
	for (const [s, e] of segments(v, start, end).reverse()) {
		const before = value.length;
		const span = on ? findSpan(value, s, e, mark) : null;
		const edit = on ? (span ? unwrap(value, s, e, span) : { value, start: s, end: e }) : wrap(value, s, e, mark);
		value = edit.value;
		last = last === -1 ? edit.end : last + value.length - before;
		first = edit.start;
	}
	return last === -1 ? unchanged : { value, start: first, end: last };
}
