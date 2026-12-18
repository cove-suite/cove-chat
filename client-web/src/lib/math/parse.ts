/**
 * A LaTeX-subset parser that produces a typed MathML tree (never a string, never HTML).
 *
 * Supported: fractions, scripts, roots, Greek letters, common operators and relations, big operators with limits,
 * `\left ... \right` pairs, matrices, accents, `\text`, font commands and spacing. Anything else makes the whole
 * formula fail (`null`), and the renderer then shows the source as inline code instead. It never throws.
 * The Android client draws the same subset (`MathParser.kt`); keep the command tables in step.
 */

/** One MathML element. `text` is the content of token elements (`mi`, `mn`, `mo`, `mtext`). */
export interface MathNode {
	tag: string;
	attrs?: Record<string, string>;
	children?: MathNode[];
	text?: string;
}

/** Longest formula we try to draw. */
export const MAX_MATH_LENGTH = 2000;
const MAX_DEPTH = 24;
const MAX_NODES = 4000;

class MathError extends Error {}

const fail = (why: string): never => {
	throw new MathError(why);
};

const GREEK: Record<string, string> = {
	alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ',
	iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ',
	sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
};
const GREEK_UPPER: Record<string, string> = {
	Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

/** Operators, relations, arrows and symbols that become `<mo>`. */
const SYMBOLS: Record<string, string> = {
	pm: '±', mp: '∓', times: '×', div: '÷', cdot: '⋅', ast: '∗', star: '⋆', circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗',
	le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
	ll: '≪', gg: '≫', lt: '<', gt: '>', mid: '∣', parallel: '∥', perp: '⊥', angle: '∠',
	to: '→', rightarrow: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
	implies: '⟹', iff: '⟺', mapsto: '↦', uparrow: '↑', downarrow: '↓',
	in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖',
	forall: '∀', exists: '∃', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨',
	partial: '∂', nabla: '∇', prime: '′', ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', therefore: '∴', because: '∵',
	lbrace: '{', rbrace: '}', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', vert: '|', Vert: '‖',
	colon: ':', degree: '°',
};
/** Symbols that are identifiers (letters), not operators. */
const SYMBOL_IDENTS: Record<string, string> = { infty: '∞', emptyset: '∅', varnothing: '∅', hbar: 'ℏ', ell: 'ℓ', aleph: 'ℵ', Re: 'ℜ', Im: 'ℑ' };
/** Escaped characters. */
const ESCAPES: Record<string, string> = { '{': '{', '}': '}', '%': '%', '&': '&', '#': '#', _: '_', $: '$', '|': '‖' };

const BIG_OPS: Record<string, { ch: string; limits: boolean }> = {
	sum: { ch: '∑', limits: true }, prod: { ch: '∏', limits: true }, coprod: { ch: '∐', limits: true },
	bigcup: { ch: '⋃', limits: true }, bigcap: { ch: '⋂', limits: true }, bigoplus: { ch: '⨁', limits: true }, bigotimes: { ch: '⨂', limits: true },
	int: { ch: '∫', limits: false }, iint: { ch: '∬', limits: false }, iiint: { ch: '∭', limits: false }, oint: { ch: '∮', limits: false },
};
/** Upright function names; the flag says whether sub/superscripts become limits (`\lim_{x\to0}`). */
const FUNCTIONS: Record<string, boolean> = {
	sin: false, cos: false, tan: false, cot: false, sec: false, csc: false, arcsin: false, arccos: false, arctan: false,
	sinh: false, cosh: false, tanh: false, log: false, ln: false, lg: false, exp: false, det: false, dim: false, deg: false,
	ker: false, hom: false, arg: false, gcd: true, lim: true, limsup: true, liminf: true, max: true, min: true, sup: true, inf: true, Pr: true,
};
const ACCENTS: Record<string, { ch: string; under?: boolean }> = {
	hat: { ch: '^' }, widehat: { ch: '^' }, bar: { ch: '¯' }, overline: { ch: '¯' }, vec: { ch: '→' }, overrightarrow: { ch: '→' },
	dot: { ch: '˙' }, ddot: { ch: '¨' }, tilde: { ch: '~' }, widetilde: { ch: '~' }, underline: { ch: '_', under: true },
};
const SPACES: Record<string, string> = { ',': '0.1667em', ':': '0.2222em', ';': '0.2778em', ' ': '0.25em', '!': '-0.1667em', quad: '1em', qquad: '2em' };
const FONTS = new Set(['mathbf', 'boldsymbol', 'mathrm', 'mathit', 'mathbb', 'textbf', 'textit', 'textrm', 'mathsf', 'mathtt', 'mathcal']);
const ENVS: Record<string, { open?: string; close?: string; left?: boolean }> = {
	matrix: {}, pmatrix: { open: '(', close: ')' }, bmatrix: { open: '[', close: ']' }, Bmatrix: { open: '{', close: '}' },
	vmatrix: { open: '|', close: '|' }, Vmatrix: { open: '‖', close: '‖' }, cases: { open: '{', left: true },
};
const DELIMS: Record<string, string> = { '(': '(', ')': ')', '[': '[', ']': ']', '|': '|', '<': '⟨', '>': '⟩', '/': '/' };
const DELIM_COMMANDS: Record<string, string> = {
	'{': '{', '}': '}', '|': '‖', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', vert: '|', Vert: '‖', lbrace: '{', rbrace: '}',
};

const BB_EXCEPTIONS: Record<string, string> = { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' };
function blackboard(text: string): string {
	let out = '';
	for (const ch of text) {
		if (BB_EXCEPTIONS[ch]) out += BB_EXCEPTIONS[ch];
		else if (ch >= 'A' && ch <= 'Z') out += String.fromCodePoint(0x1d538 + ch.charCodeAt(0) - 65);
		else if (ch >= 'a' && ch <= 'z') out += String.fromCodePoint(0x1d552 + ch.charCodeAt(0) - 97);
		else if (ch >= '0' && ch <= '9') out += String.fromCodePoint(0x1d7d8 + ch.charCodeAt(0) - 48);
		else out += ch;
	}
	return out;
}

const tok = (tag: 'mi' | 'mn' | 'mo' | 'mtext', text: string, attrs?: Record<string, string>): MathNode => ({ tag, text, ...(attrs ? { attrs } : {}) });
const row = (children: MathNode[]): MathNode => (children.length === 1 ? children[0] : { tag: 'mrow', children });
const el = (tag: string, children: MathNode[], attrs?: Record<string, string>): MathNode => ({ tag, children, ...(attrs ? { attrs } : {}) });

/** An atom plus what the script step needs to know about it. */
interface Atom {
	node: MathNode;
	/** Big operator or function with movable limits: scripts become under/over. */
	limits?: boolean;
	/** Named function (`\sin`): gets a thin space after it when nothing follows tightly. */
	fn?: boolean;
}

class Parser {
	private pos = 0;
	private nodes = 0;
	private readonly src: string;
	private readonly depth: number;

	constructor(src: string, depth: number) {
		this.src = src;
		this.depth = depth;
	}

	parseAll(): MathNode[] {
		const out = this.sequence();
		this.skipSpace();
		if (this.pos < this.src.length) fail('unexpected closing token');
		return out;
	}

	private skipSpace() {
		while (this.pos < this.src.length && /\s/.test(this.src[this.pos])) this.pos++;
	}

	private count() {
		if (++this.nodes > MAX_NODES) fail('too large');
	}

	/** True at a token that ends the current sequence (`}`, `&`, `\\`, `\right`, `\end`, `]` when asked). */
	private atStop(): boolean {
		const rest = this.src.slice(this.pos, this.pos + 8);
		return rest[0] === '}' || rest[0] === '&' || rest.startsWith('\\\\') || /^\\(?:right|end)(?![A-Za-z])/.test(rest);
	}

	private sequence(): MathNode[] {
		if (this.depth > MAX_DEPTH) fail('too deep');
		const out: MathNode[] = [];
		for (;;) {
			this.skipSpace();
			if (this.pos >= this.src.length || this.atStop()) break;
			const atom = this.withScripts();
			out.push(atom.node);
			this.count();
			if (atom.fn) {
				const next = this.src[this.pos + 0];
				if (next !== '(' && !/^(?:msup|msub|msubsup|munder|mover|munderover)$/.test(atom.node.tag)) {
					out.push(el('mspace', [], { width: '0.1667em' }));
				}
			}
		}
		return out;
	}

	private group(): MathNode {
		// `{` already seen at pos.
		this.pos++;
		const inner = new Parser(this.src, this.depth + 1);
		inner.pos = this.pos;
		const nodes = inner.sequence();
		this.nodes += inner.nodes;
		this.pos = inner.pos;
		if (this.src[this.pos] !== '}') fail('missing }');
		this.pos++;
		return nodes.length === 1 ? nodes[0] : el('mrow', nodes);
	}

	/** One argument: a `{group}` or a single atom (`\frac12`, `x^2`). */
	private arg(): MathNode {
		this.skipSpace();
		if (this.pos >= this.src.length) fail('missing argument');
		if (this.src[this.pos] === '{') return this.group();
		if (this.atStop()) fail('missing argument');
		if (/\d/.test(this.src[this.pos])) {
			// TeX takes one digit for an unbraced argument: \frac12 is 1 over 2.
			return tok('mn', this.src[this.pos++]);
		}
		return this.atom().node;
	}

	/** Raw text up to the matching `}`; the `{` must be next. */
	private rawGroup(): string {
		this.skipSpace();
		if (this.src[this.pos] !== '{') fail('expected {');
		let depth = 0;
		const start = this.pos + 1;
		for (let i = this.pos; i < this.src.length; i++) {
			const c = this.src[i];
			if (c === '\\') i++;
			else if (c === '{') depth++;
			else if (c === '}' && --depth === 0) {
				this.pos = i + 1;
				return this.src.slice(start, i);
			}
		}
		return fail('missing }');
	}

	private withScripts(): Atom {
		const atom = this.atom();
		let limits = atom.limits;
		let sub: MathNode | undefined;
		let sup: MathNode | undefined;
		for (;;) {
			this.skipSpace();
			const c = this.src[this.pos];
			if (c === '^' || c === '_') {
				this.pos++;
				const arg = this.arg();
				if (c === '^') {
					if (sup) fail('double superscript');
					sup = arg;
				} else {
					if (sub) fail('double subscript');
					sub = arg;
				}
			} else if (c === "'") {
				this.pos++;
				const prime = tok('mo', '′');
				sup = sup ? el('mrow', [sup, prime]) : prime;
			} else if (this.src.startsWith('\\limits', this.pos)) {
				this.pos += 7;
				limits = true;
			} else if (this.src.startsWith('\\nolimits', this.pos)) {
				this.pos += 9;
				limits = false;
			} else break;
		}
		if (!sub && !sup) return { ...atom, limits };
		const base = atom.node;
		let node: MathNode;
		if (limits) {
			node = sub && sup ? el('munderover', [base, sub, sup]) : sub ? el('munder', [base, sub]) : el('mover', [base, sup!]);
		} else {
			node = sub && sup ? el('msubsup', [base, sub, sup]) : sub ? el('msub', [base, sub]) : el('msup', [base, sup!]);
		}
		return { node, fn: atom.fn };
	}

	private atom(): Atom {
		this.skipSpace();
		const c = this.src[this.pos];
		if (c === undefined) return fail('unexpected end');
		if (c === '{') return { node: this.group() };
		if (c === '\\') return this.command();
		if (c === '^' || c === '_') return { node: el('mrow', []) };
		if (/\d/.test(c) || (c === '.' && /\d/.test(this.src[this.pos + 1] ?? ''))) {
			const m = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(this.src.slice(this.pos))!;
			this.pos += m[0].length;
			return { node: tok('mn', m[0]) };
		}
		const cp = this.src.codePointAt(this.pos)!;
		const ch = String.fromCodePoint(cp);
		this.pos += ch.length;
		if (/\p{L}/u.test(ch)) return { node: tok('mi', ch) };
		switch (ch) {
			case '-':
				return { node: tok('mo', '−') };
			case '*':
				return { node: tok('mo', '∗') };
			case '~':
				return { node: el('mspace', [], { width: '0.25em' }) };
			case '+': case '=': case '<': case '>': case '/': case '!': case ',': case ';': case ':': case '.':
				return { node: tok('mo', ch) };
			// Plain brackets and bars hug their content (no operator spacing, no stretching); \left and \right stretch.
			case '(': case ')': case '[': case ']': case '|':
				return { node: tok('mo', ch, { stretchy: 'false', lspace: '0', rspace: '0' }) };
		}
		if (/[\p{S}\p{P}]/u.test(ch) && !'&%#$@`"'.includes(ch)) return { node: tok('mo', ch) };
		return fail(`unsupported character ${ch}`);
	}

	private delimiter(): string {
		this.skipSpace();
		const c = this.src[this.pos];
		if (c === '.') {
			this.pos++;
			return '';
		}
		if (c === '\\') {
			const m = /^\\([A-Za-z]+|.)/.exec(this.src.slice(this.pos))!;
			const d = DELIM_COMMANDS[m[1]];
			if (d === undefined) return fail('unknown delimiter');
			this.pos += m[0].length;
			return d;
		}
		if (c !== undefined && DELIMS[c]) {
			this.pos++;
			return DELIMS[c];
		}
		return fail('bad delimiter');
	}

	private fence(ch: string): MathNode[] {
		return ch ? [tok('mo', ch, { fence: 'true', stretchy: 'true', lspace: '0', rspace: '0' })] : [];
	}

	private command(): Atom {
		const m = /^\\([A-Za-z]+|.)/s.exec(this.src.slice(this.pos));
		if (!m) return fail('lone backslash');
		const name = m[1];
		this.pos += m[0].length;
		if (/^[A-Za-z]+$/.test(name)) return this.named(name);

		if (name in SPACES) return { node: el('mspace', [], { width: SPACES[name] }) };
		if (name in ESCAPES) return { node: tok('{}|'.includes(name) ? 'mo' : 'mi', ESCAPES[name]) };
		return fail(`unknown command \\${name}`);
	}

	private named(name: string): Atom {
		if (GREEK[name]) return { node: tok('mi', GREEK[name]) };
		if (GREEK_UPPER[name]) return { node: tok('mi', GREEK_UPPER[name], { mathvariant: 'normal' }) };
		if (SYMBOL_IDENTS[name]) return { node: tok('mi', SYMBOL_IDENTS[name], { mathvariant: 'normal' }) };
		if (SYMBOLS[name]) return { node: tok('mo', SYMBOLS[name]) };
		if (BIG_OPS[name]) return { node: tok('mo', BIG_OPS[name].ch, { largeop: 'true', movablelimits: 'true' }), limits: BIG_OPS[name].limits };
		if (name in FUNCTIONS) return { node: tok('mi', name), limits: FUNCTIONS[name], fn: true };
		if (name in SPACES) return { node: el('mspace', [], { width: SPACES[name] }) };
		if (name === 'bmod') return { node: tok('mo', 'mod') };

		switch (name) {
			case 'frac':
			case 'dfrac':
			case 'tfrac': {
				const num = this.arg();
				const den = this.arg();
				const f = el('mfrac', [num, den]);
				if (name === 'frac') return { node: f };
				return { node: el('mstyle', [f], { displaystyle: name === 'dfrac' ? 'true' : 'false', scriptlevel: '0' }) };
			}
			case 'binom': {
				const n = this.arg();
				const k = this.arg();
				return { node: el('mrow', [...this.fence('('), el('mfrac', [n, k], { linethickness: '0' }), ...this.fence(')')]) };
			}
			case 'sqrt': {
				this.skipSpace();
				if (this.src[this.pos] === '[') {
					const end = this.src.indexOf(']', this.pos);
					if (end === -1) return fail('missing ]');
					const index = new Parser(this.src.slice(this.pos + 1, end), this.depth + 1).parseAll();
					this.pos = end + 1;
					const radicand = this.arg();
					return { node: el('mroot', [radicand, row(index)]) };
				}
				return { node: el('msqrt', [this.arg()]) };
			}
			case 'text':
			case 'mbox':
			case 'textnormal':
				return { node: tok('mtext', this.rawGroup()) };
			case 'operatorname':
				return { node: tok('mi', this.rawGroup().replace(/\s+/g, '')), fn: true };
			case 'left': {
				const open = this.delimiter();
				const inner = new Parser(this.src, this.depth + 1);
				inner.pos = this.pos;
				const body = inner.sequence();
				this.nodes += inner.nodes;
				this.pos = inner.pos;
				if (!this.src.startsWith('\\right', this.pos)) return fail('missing \\right');
				this.pos += 6;
				const close = this.delimiter();
				return { node: el('mrow', [...this.fence(open), ...body, ...this.fence(close)]) };
			}
			case 'begin':
				return { node: this.environment() };
			case 'displaystyle':
			case 'textstyle':
			case 'scriptstyle':
				return { node: el('mrow', []) };
		}
		if (name in ACCENTS) {
			const a = ACCENTS[name];
			const base = this.arg();
			return { node: el(a.under ? 'munder' : 'mover', [base, tok('mo', a.ch, { stretchy: 'true' })], a.under ? { accentunder: 'true' } : { accent: 'true' }) };
		}
		if (FONTS.has(name)) return { node: this.font(name) };
		return fail(`unknown command \\${name}`);
	}

	private font(name: string): MathNode {
		const arg = this.arg();
		const apply = (n: MathNode): MathNode => {
			if (n.tag === 'mi' || n.tag === 'mn' || n.tag === 'mo' || n.tag === 'mtext') {
				const attrs = { ...n.attrs };
				let text = n.text ?? '';
				switch (name) {
					case 'mathbf': case 'boldsymbol': case 'textbf':
						attrs.bold = 'true';
						if (name !== 'boldsymbol') attrs.mathvariant = 'normal';
						break;
					case 'mathrm': case 'textrm':
						attrs.mathvariant = 'normal';
						break;
					case 'mathbb':
						text = blackboard(text);
						attrs.mathvariant = 'normal';
						break;
					case 'mathsf':
						attrs.mathvariant = 'normal';
						attrs.sans = 'true';
						break;
					case 'mathtt':
						attrs.mathvariant = 'normal';
						attrs.mono = 'true';
						break;
					case 'textit': case 'mathit': case 'mathcal':
						break;
				}
				return { ...n, text, attrs };
			}
			return n.children ? { ...n, children: n.children.map(apply) } : n;
		};
		return apply(arg);
	}

	private environment(): MathNode {
		const env = this.rawGroup().trim();
		const spec = ENVS[env];
		if (!spec) return fail(`unknown environment ${env}`);
		const rows: MathNode[] = [];
		let cells: MathNode[] = [];
		for (;;) {
			const inner = new Parser(this.src, this.depth + 1);
			inner.pos = this.pos;
			const cell = inner.sequence();
			this.nodes += inner.nodes;
			this.pos = inner.pos;
			cells.push(el('mtd', [row(cell.length ? cell : [el('mrow', [])])]));
			if (this.src[this.pos] === '&') {
				this.pos++;
			} else if (this.src.startsWith('\\\\', this.pos)) {
				this.pos += 2;
				rows.push(el('mtr', cells));
				cells = [];
			} else if (this.src.startsWith('\\end', this.pos)) {
				this.pos += 4;
				if (this.rawGroup().trim() !== env) return fail('mismatched \\end');
				// A trailing `\\` leaves one empty cell that is not a row.
				const empty = cells.length === 1 && cells[0].children?.[0]?.tag === 'mrow' && !cells[0].children[0].children?.length;
				if (!empty || !rows.length) rows.push(el('mtr', cells));
				break;
			} else return fail('unterminated environment');
		}
		const table = el('mtable', rows, spec.left ? { columnalign: 'left left', columnspacing: '1em' } : { columnspacing: '1em' });
		return el('mrow', [...this.fence(spec.open ?? ''), table, ...this.fence(spec.close ?? '')]);
	}
}

/**
 * Parses LaTeX into MathML children (to be wrapped in `<math>`).
 *
 * @param src - Formula source without the `$` markers.
 * @returns The tree, or null when the formula is empty, too long or uses something outside the subset.
 */
export function parseLatex(src: string): MathNode[] | null {
	if (!src.trim() || src.length > MAX_MATH_LENGTH) return null;
	try {
		const nodes = new Parser(src, 0).parseAll();
		return nodes.length ? nodes : null;
	} catch (e) {
		if (e instanceof MathError) return null;
		return null;
	}
}
