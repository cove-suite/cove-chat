/// <reference types="node" />
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'layout-direction.css'), 'utf8');
/** Selectors of the rules that set `text-align` under the layout mismatch, one per direction. */
const alignRules = [...css.matchAll(/([^{}]+)\{\s*text-align:\s*(left|right);\s*\}/g)].map((m) => ({ selector: m[1].trim(), align: m[2] }));

/** jsdom has no `:has()`; that part only skips containers, which this test does not need. */
const withoutHas = (selector: string) => selector.replace(/:not\(:has\([^)]*\)\)/, '');

function build(dir: 'rtl' | 'ltr') {
	document.documentElement.setAttribute('dir', dir);
	document.documentElement.setAttribute('data-layout-mismatch', '');
	document.body.innerHTML = `
		<div id="chrome"><span id="label">Search</span></div>
		<div id="body" dir="auto"><p id="para">New login to your account</p><div id="nested"><span id="deep">x</span></div></div>
		<div id="para-auto"><p dir="auto" id="own">Own direction</p></div>
		<blockquote><p id="quote">quoted</p></blockquote>`;
}

afterEach(() => {
	document.documentElement.removeAttribute('dir');
	document.documentElement.removeAttribute('data-layout-mismatch');
	document.body.innerHTML = '';
});

describe('layout direction text alignment', () => {
	it.each(['rtl', 'ltr'] as const)('aligns text inside a text-start button to the start of a forced %s layout', (dir) => {
		build(dir);
		document.body.innerHTML = '<button class="text-start"><span id="status">آنلاین</span></button><p class="text-center"><span id="centred">x</span></p>';
		const selector = withoutHas(alignRules.find((r) => r.align === (dir === 'rtl' ? 'right' : 'left'))!.selector);
		expect(document.getElementById('status')!.matches(selector)).toBe(true);
		expect(document.getElementById('centred')!.matches(selector)).toBe(false);
	});

	it.each([
		['rtl', 'right'],
		['ltr', 'left'],
	] as const)('starts an empty message box on the start side of a %s layout, and leaves a filled one to its text', (dir, align) => {
		document.documentElement.setAttribute('dir', dir);
		document.body.innerHTML = '<div id="box" role="textbox" dir="auto" data-placeholder="پیام"></div>';
		const rule = [...css.matchAll(/(html[^{}]*:empty) \{\s*direction: (rtl|ltr);\s*text-align: (left|right);\s*\}/g)].find((m) => m[2] === dir)!;
		expect(rule[3]).toBe(align);
		const box = document.getElementById('box')!;
		expect(box.matches(rule[1])).toBe(true);
		box.textContent = 'Hi';
		expect(box.matches(rule[1])).toBe(false);
	});

	it('has one alignment rule per forced direction', () => {
		expect(alignRules.map((r) => r.align).sort()).toEqual(['left', 'right']);
	});

	it.each([
		['rtl', 'right'],
		['ltr', 'left'],
	] as const)('under a forced %s layout it aligns UI text to the %s but never content inside [dir=auto] or a quote', (dir, align) => {
		build(dir);
		const rule = alignRules.find((r) => r.align === align)!;
		const selector = withoutHas(rule.selector);
		const hits = (id: string) => document.getElementById(id)!.matches(selector);
		// The UI chrome follows the forced layout.
		expect(hits('label')).toBe(true);
		// Message text: a paragraph, a nested block and a span inside the dir=auto body, and an element that is dir=auto itself.
		expect(hits('para')).toBe(false);
		expect(hits('deep')).toBe(false);
		expect(hits('own')).toBe(false);
		expect(hits('quote')).toBe(false);
	});

	it('does not match when the layout is not forced', () => {
		build('rtl');
		document.documentElement.removeAttribute('data-layout-mismatch');
		const rule = alignRules.find((r) => r.align === 'right')!;
		expect(document.getElementById('label')!.matches(withoutHas(rule.selector))).toBe(false);
	});
});
