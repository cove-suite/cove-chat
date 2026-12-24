import { describe, expect, it } from 'vitest';

import { hasMark, toggleMark, type Mark } from './formatting';
import { parseInline } from './markdown';

/** `[` and `]` mark the selection. */
function at(marked: string) {
	const start = marked.indexOf('^');
	const end = marked.indexOf('$') - 1;
	return { value: marked.replace('^', '').replace('$', ''), start, end };
}
const press = (marked: string, mark: Mark, href?: string) => {
	const { value, start, end } = at(marked);
	const edit = toggleMark(value, start, end, mark, href);
	return `${edit.value.slice(0, edit.start)}^${edit.value.slice(edit.start, edit.end)}$${edit.value.slice(edit.end)}`;
};

describe('toggleMark', () => {
	it.each([
		['bold', '**'],
		['italic', '_'],
		['underline', '++'],
		['strike', '~~'],
		['spoiler', '||'],
		['code', '`'],
	] as [Mark, string][])('puts %s on and takes it off again', (mark, d) => {
		const on = press('a ^word$ b', mark);
		expect(on).toBe(`a ${d}^word$${d} b`);
		expect(press(on, mark)).toBe('a ^word$ b');
		expect(press(`a ^${d}word${d}$ b`, mark)).toBe('a ^word$ b');
	});

	it('is on only when the whole selection has the mark', () => {
		const some = at('^**a** b$');
		expect(hasMark(some.value, some.start, some.end, 'bold')).toBe(false);
		expect(press('^**a** b$', 'bold')).toBe('**^a b$**');
		const all = at('**one ^two$ three**');
		expect(hasMark(all.value, all.start, all.end, 'bold')).toBe(true);
		expect(press('**one ^two$ three**', 'bold')).toBe('one ^two$ three');
	});

	it('nests with other marks', () => {
		expect(press('**^x$**', 'underline')).toBe('**++^x$++**');
		expect(press('**++^x$++**', 'bold')).toBe('++^x$++');
		expect(press('**^x$**', 'italic')).toBe('**_^x$_**');
		expect(parseInline('**_x_**')[0]).toMatchObject({ type: 'bold', children: [{ type: 'italic' }] });
	});

	it('takes whole words for marks that cannot start inside one', () => {
		expect(press('say hel^lo$ now', 'spoiler')).toBe('say ||^hello$|| now');
		expect(press('می‌^روم$', 'underline')).toBe('++^می‌روم$++');
		expect(press('hel^lo$', 'bold')).toBe('hel**^lo$**');
	});

	it('marks each line on its own, and leaves spaces outside', () => {
		expect(press('^one \n two$', 'spoiler')).toBe('||^one|| \n ||two$||');
		expect(press('||^one|| \n ||two$||', 'spoiler')).toBe('^one \n two$');
	});

	it('quotes whole lines, fences several lines of code and links', () => {
		expect(press('a\n^b\nc$', 'quote')).toBe('a\n^> b\n> c$');
		expect(press('a\n^> b\n> c$', 'quote')).toBe('a\n^b\nc$');
		expect(press('^a\nb$', 'code')).toBe('```\n^a\nb$\n```');
		expect(press('```\n^a\nb$\n```', 'code')).toBe('^a\nb$');
		expect(press('see ^here$', 'link', 'https://x.example/a_(b)')).toBe('see [^here$](https://x.example/a_%28b%29)');
		expect(press('see [^here$](https://x.example)', 'link')).toBe('see ^here$');
	});

	it('does nothing without a selection', () => {
		expect(toggleMark('abc', 1, 1, 'bold')).toEqual({ value: 'abc', start: 1, end: 1 });
	});
});
