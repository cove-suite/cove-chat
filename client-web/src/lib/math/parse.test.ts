import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MAX_MATH_LENGTH, parseLatex } from './parse';
import { renderMathml } from './render';

/** Compact MathML for assertions. */
function ml(src: string, display = false): string | null {
	const nodes = parseLatex(src);
	if (!nodes) return null;
	return renderToStaticMarkup(renderMathml(nodes, display))
		.replace(/^<math[^>]*>/, '')
		.replace(/<\/math>$/, '');
}

describe('parseLatex', () => {
	it('parses variables, numbers and operators', () => {
		expect(ml('a+b=12.5')).toBe('<mi>a</mi><mo>+</mo><mi>b</mi><mo>=</mo><mn>12.5</mn>');
		expect(ml('x-1')).toBe('<mi>x</mi><mo>−</mo><mn>1</mn>');
	});

	it('parses scripts with and without groups', () => {
		expect(ml('x^2')).toBe('<msup><mi>x</mi><mn>2</mn></msup>');
		expect(ml('x_{i+1}^{n}')).toBe('<msubsup><mi>x</mi><mrow><mi>i</mi><mo>+</mo><mn>1</mn></mrow><mi>n</mi></msubsup>');
		expect(ml("f'")).toBe('<msup><mi>f</mi><mo>′</mo></msup>');
	});

	it('parses fractions in the three flavours', () => {
		expect(ml('\\frac{1}{n}')).toBe('<mfrac><mn>1</mn><mi>n</mi></mfrac>');
		expect(ml('\\frac12')).toBe('<mfrac><mn>1</mn><mn>2</mn></mfrac>');
		expect(ml('\\dfrac{a}{b}')).toContain('displaystyle="true"');
		expect(ml('\\binom{n}{k}')).toContain('linethickness="0"');
	});

	it('parses roots', () => {
		expect(ml('\\sqrt{x}')).toBe('<msqrt><mi>x</mi></msqrt>');
		expect(ml('\\sqrt[3]{x}')).toBe('<mroot><mi>x</mi><mn>3</mn></mroot>');
	});

	it('knows Greek letters, operators and relations', () => {
		expect(ml('\\alpha\\Omega')).toBe('<mi>α</mi><mi mathvariant="normal">Ω</mi>');
		expect(ml('a\\pm b\\times c\\cdot d')).toContain('<mo>±</mo>');
		for (const c of ['le', 'ge', 'ne', 'approx', 'infty', 'to', 'in', 'subset', 'cup', 'cap', 'forall', 'exists', 'partial', 'nabla', 'ldots']) {
			expect(parseLatex(`a \\${c} b`), c).not.toBeNull();
		}
		expect(ml('\\infty')).toBe('<mi mathvariant="normal">∞</mi>');
	});

	it('puts limits on big operators', () => {
		expect(ml('\\sum_{k=0}^{n-1} 2^k')).toContain('<munderover><mo largeop="true" movablelimits="true">∑</mo>');
		expect(ml('\\lim_{x\\to 0} f(x)')).toContain('<munder><mi>lim</mi>');
		expect(ml('\\int_0^1 x\\,dx')).toContain('<msubsup><mo largeop="true" movablelimits="true">∫</mo>');
		expect(ml('\\int\\limits_0^1 x')).toContain('<munderover>');
		expect(ml('\\prod_{i} a_i')).toContain('<munder><mo largeop="true"');
	});

	it('parses \\left ... \\right pairs', () => {
		const out = ml('\\left( \\frac{a}{b} \\right)')!;
		expect(out).toMatch(/^<mrow><mo fence="true" stretchy="true" lspace="0" rspace="0">\(<\/mo><mfrac>/);
		expect(out).toMatch(/<mo fence="true" stretchy="true" lspace="0" rspace="0">\)<\/mo><\/mrow>$/);
		expect(ml('\\left\\{ x \\right.')).toContain('{');
		expect(ml('\\left| x \\right|')).toContain('|');
		expect(ml('\\left[ x \\right]')).toContain('[');
		expect(ml('\\left\\langle x \\right\\rangle')).toContain('⟨');
	});

	it('parses matrices', () => {
		const out = ml('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}')!;
		expect(out).toContain('<mtable');
		expect((out.match(/<mtr>/g) ?? []).length).toBe(2);
		expect((out.match(/<mtd>/g) ?? []).length).toBe(4);
		expect(out).toContain('>(</mo>');
		expect(ml('\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}')).toContain('>[</mo>');
		expect(ml('\\begin{matrix}1&2\\end{matrix}')).not.toContain('fence');
		// a trailing \\ does not add an empty row
		expect((ml('\\begin{matrix}1&2\\\\3&4\\\\\\end{matrix}')!.match(/<mtr>/g) ?? []).length).toBe(2);
	});

	it('parses accents', () => {
		expect(ml('\\hat{x}')).toBe('<mover accent="true"><mi>x</mi><mo stretchy="true">^</mo></mover>');
		expect(ml('\\bar x')).toContain('¯');
		expect(ml('\\vec{v}')).toContain('→');
		expect(ml('\\dot{y}')).toContain('˙');
	});

	it('parses text and font commands', () => {
		expect(ml('\\text{if } x')).toBe('<mtext>if </mtext><mi>x</mi>');
		expect(ml('\\mathbf{v}')).toBe('<mi mathvariant="normal" style="font-weight:700">v</mi>');
		expect(ml('\\mathrm{d}x')).toBe('<mi mathvariant="normal">d</mi><mi>x</mi>');
		expect(ml('\\mathbb{R}')).toContain('ℝ');
	});

	it('parses spacing commands', () => {
		expect(ml('a\\,b')).toContain('width="0.1667em"');
		expect(ml('a\\quad b')).toContain('width="1em"');
		expect(ml('a\\!b')).toContain('width="-0.1667em"');
	});

	it('draws named functions upright with a thin space', () => {
		expect(ml('\\sin x')).toBe('<mi>sin</mi><mspace width="0.1667em"></mspace><mi>x</mi>');
		expect(ml('\\sin(x)')).toBe('<mi>sin</mi><mo stretchy="false" lspace="0" rspace="0">(</mo><mi>x</mi><mo stretchy="false" lspace="0" rspace="0">)</mo>');
	});

	it('returns null for anything outside the subset instead of throwing', () => {
		for (const bad of [
			'\\foo', '\\frac{1}', '{x', 'x}', '\\left( x', '\\begin{align} a \\end{align}', '\\begin{matrix} a', 'x^', 'x^1^2', '\\sqrt[3', '\\text{abc',
			'a & b', '\\\\', '\\', '', '   ', '#', '\\begin{pmatrix} a \\end{bmatrix}', '\\right)', 'x_', '\\frac',
		]) {
			expect(() => parseLatex(bad), bad).not.toThrow();
			expect(parseLatex(bad), bad).toBeNull();
		}
	});

	it('refuses oversized and deeply nested formulas', () => {
		expect(parseLatex('x'.repeat(MAX_MATH_LENGTH + 1))).toBeNull();
		expect(parseLatex('x'.repeat(MAX_MATH_LENGTH))).not.toBeNull();
		expect(parseLatex('{'.repeat(200) + 'x' + '}'.repeat(200))).toBeNull();
	});

	it('draws the design samples', () => {
		expect(parseLatex('x = \\frac{5 \\pm \\sqrt{25 - 24}}{2}')).not.toBeNull();
		expect(parseLatex('t = 2^n - 1')).not.toBeNull();
		expect(parseLatex('\\bar x = \\frac{1}{n}\\sum x_i')).not.toBeNull();
		expect(parseLatex('a^2+b^2')).not.toBeNull();
	});

	it('sets the display mode on <math>', () => {
		const nodes = parseLatex('x')!;
		expect(renderToStaticMarkup(renderMathml(nodes, true))).toContain('display="block"');
		expect(renderToStaticMarkup(renderMathml(nodes, false))).toContain('display="inline"');
	});

	it('never puts markup from the source into the output', () => {
		const out = ml('\\text{<script>alert(1)</script>}')!;
		expect(out).not.toContain('<script');
		expect(out).toContain('&lt;script&gt;');
	});
});
