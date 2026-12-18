import type { Token, TokenKind } from './types';

/**
 * Our own small tokenizer: one scanner driven by a per-language description. It is not a parser; it only has to
 * colour keywords, strings, comments, numbers, types and calls well enough to read code in a chat bubble.
 * This whole module is loaded lazily (see ./index.ts), so keep it free of dependencies.
 */

interface Lang {
	/** Space separated keywords. */
	kw?: string;
	/** Space separated built-in type names. */
	ty?: string;
	/** Keywords and types ignore case (SQL). */
	ci?: boolean;
	/** Line comment starters. */
	lc?: string[];
	/** Block comment [open, close] pairs. */
	bc?: [string, string][];
	/** Quote characters of single-line strings. */
	q?: string;
	/** Quote characters of strings that may span lines (template literals, Go raw strings). */
	mq?: string;
	/** Triple-quoted strings (Python). */
	tq?: boolean;
	/** Rust: a single quote opens a char literal only when it closes within a character or an escape. */
	chars?: boolean;
	/** Capitalised identifiers are types. */
	cap?: boolean;
	/** An identifier directly followed by `(` is a function. */
	call?: boolean;
	/** `@name` is an annotation (shown as a type). */
	at?: boolean;
	/** `$name` and `${...}` are variables (shown as types). */
	dollar?: boolean;
	/** Dashes may be part of an identifier (CSS, HTML attributes, YAML keys). */
	dash?: boolean;
	/** Identifier followed by `:` is a key (shown as a type). */
	key?: boolean;
	/** `#` starts a comment only at the start of a line or after a space. */
	hashComment?: boolean;
	/** Custom scanning mode. */
	mode?: 'markup' | 'css';
}

const JS_KW =
	'break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of package private protected public return static super switch this throw true try typeof undefined var void while with yield async await as readonly abstract declare namespace type satisfies keyof get set';
const JS_TY = 'string number boolean any unknown never object symbol bigint void Array Promise Record Map Set Partial Readonly Date Error';

const LANGS: Record<string, Lang> = {
	js: { kw: JS_KW, ty: JS_TY, lc: ['//'], bc: [['/*', '*/']], q: '"\'', mq: '`', cap: true, call: true, at: true },
	python: {
		kw: 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls',
		ty: 'int float str bool list dict set tuple bytes object type complex range',
		lc: ['#'],
		q: '"\'',
		tq: true,
		cap: true,
		call: true,
		at: true,
	},
	go: {
		kw: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota',
		ty: 'int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr float32 float64 complex64 complex128 string bool byte rune error any comparable',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"\'',
		mq: '`',
		cap: true,
		call: true,
	},
	rust: {
		kw: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while macro_rules',
		ty: 'i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box Rc Arc',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"\'',
		chars: true,
		cap: true,
		call: true,
	},
	java: {
		kw: 'abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while true false null var record sealed permits yield',
		ty: 'int long short byte float double boolean char void String Object Integer List Map Set',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"\'',
		cap: true,
		call: true,
		at: true,
	},
	kotlin: {
		kw: 'abstract as break by catch class companion const continue crossinline data do else enum external false final finally for fun get if import in infix init inline inner interface internal is it lateinit noinline null object open operator out override package private protected public reified return sealed set super suspend this throw true try typealias val var vararg when where while',
		ty: 'Int Long Short Byte Float Double Boolean Char String Unit Any Nothing List Map Set Array',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"\'',
		cap: true,
		call: true,
		at: true,
	},
	c: {
		kw: 'auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while class namespace template typename public private protected virtual override final new delete this try catch throw using operator constexpr nullptr true false noexcept explicit friend mutable static_cast dynamic_cast const_cast reinterpret_cast',
		ty: 'int long short char float double void unsigned signed bool size_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t string vector map set auto',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"\'',
		cap: false,
		call: true,
	},
	csharp: {
		kw: 'abstract as base break case catch checked class const continue default delegate do else enum event explicit extern false finally fixed for foreach goto if implicit in interface internal is lock namespace new null operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw true try typeof unchecked unsafe using virtual volatile while async await var record init get set yield where when',
		ty: 'int long short byte sbyte uint ulong ushort float double decimal bool char string object void dynamic List Dictionary Task',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"\'',
		cap: true,
		call: true,
	},
	swift: {
		kw: 'actor any as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate final for func guard if import in indirect infix init inout internal is lazy let nil open operator override postfix prefix private protocol public repeat rethrows return self Self static struct subscript super switch throw throws true try typealias var where while willSet didSet',
		ty: 'Int Int8 Int16 Int32 Int64 UInt Float Double Bool String Character Array Dictionary Set Optional Any AnyObject Void',
		lc: ['//'],
		bc: [['/*', '*/']],
		q: '"',
		cap: true,
		call: true,
		at: true,
	},
	sql: {
		kw: 'select from where and or not in is null like between join inner left right full outer cross on as group by order having limit offset insert into values update set delete create table alter drop index view primary key foreign references unique default constraint distinct union all case when then else end exists asc desc with returning begin commit rollback truncate add column if cascade true false',
		ty: 'int integer bigint smallint serial text varchar char boolean bool date time timestamp timestamptz numeric decimal float double real json jsonb uuid blob',
		ci: true,
		lc: ['--'],
		bc: [['/*', '*/']],
		q: '\'"',
		call: true,
	},
	bash: {
		kw: 'if then else elif fi for while until do done case esac in function select time return exit break continue local export readonly declare unset source alias echo cd set shift trap true false',
		lc: ['#'],
		hashComment: true,
		q: '"\'',
		dollar: true,
	},
	json: { kw: 'true false null', q: '"', key: true },
	yaml: { kw: 'true false null yes no on off', lc: ['#'], hashComment: true, q: '"\'', key: true, dash: true },
	markup: { mode: 'markup', q: '"\'' },
	css: { mode: 'css', bc: [['/*', '*/']], q: '"\'', dash: true },
	generic: {
		kw: 'if else for while do return function fn func def class struct enum interface import export from as in is not and or new null nil none true false try catch except finally throw raise switch case break continue let var const static public private protected',
		lc: ['//', '#'],
		hashComment: true,
		bc: [['/*', '*/']],
		q: '"\'',
		mq: '`',
		cap: true,
		call: true,
	},
};

const ALIASES: Record<string, string> = {
	js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', javascript: 'js', ts: 'js', tsx: 'js', typescript: 'js', node: 'js',
	py: 'python', python: 'python', python3: 'python', py3: 'python',
	go: 'go', golang: 'go',
	rs: 'rust', rust: 'rust',
	java: 'java',
	kt: 'kotlin', kts: 'kotlin', kotlin: 'kotlin',
	c: 'c', h: 'c', cpp: 'c', 'c++': 'c', cc: 'c', cxx: 'c', hpp: 'c', hh: 'c',
	cs: 'csharp', csharp: 'csharp', 'c#': 'csharp',
	swift: 'swift',
	sql: 'sql', mysql: 'sql', postgres: 'sql', postgresql: 'sql', psql: 'sql', sqlite: 'sql',
	bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', shellscript: 'bash',
	json: 'json', jsonc: 'json', json5: 'json',
	yaml: 'yaml', yml: 'yaml',
	html: 'markup', xml: 'markup', svg: 'markup', xhtml: 'markup', htm: 'markup', vue: 'markup',
	css: 'css', scss: 'css', less: 'css',
};

/** The canonical language id for a fence label (`golang` becomes `go`); unknown labels map to `generic`. */
export function canonicalLanguage(label: string): string {
	return ALIASES[label.trim().toLowerCase()] ?? 'generic';
}

const wordSets = new Map<string, Set<string>>();
function wordSet(words: string | undefined, ci: boolean | undefined): Set<string> {
	if (!words) return EMPTY;
	const key = `${ci ? 'i' : 's'}:${words}`;
	let set = wordSets.get(key);
	if (!set) {
		set = new Set(words.split(' ').map((w) => (ci ? w.toLowerCase() : w)));
		wordSets.set(key, set);
	}
	return set;
}
const EMPTY = new Set<string>();

const NUMBER = /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[a-zA-Z]*|\.\d[\d_]*(?:[eE][+-]?\d+)?)/;
const IDENT = /^[\p{L}_$][\p{L}\p{N}_$]*/u;
const IDENT_DASH = /^[\p{L}_][\p{L}\p{N}_-]*/u;
const CHAR_LIT = /^'(?:\\.[^'\n]{0,8}|[^\\'\n])'/;
const isIdentChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_$]/u.test(c);

/** Longest source the tokenizer will colour; bigger blocks stay plain so a huge paste cannot stall the UI. */
export const MAX_HIGHLIGHT_LENGTH = 20000;

/** Joins neighbouring runs of the same kind. */
function push(out: Token[], kind: TokenKind | undefined, text: string): void {
	if (!text) return;
	const last = out[out.length - 1];
	if (last && last.kind === kind) last.text += text;
	else out.push({ kind, text });
}

/** End index of a string that starts at [i] with quote [q]; unterminated strings end at the line end (or never, if [multi]). */
function stringEnd(s: string, i: number, q: string, multi: boolean): number {
	for (let j = i + 1; j < s.length; j++) {
		const c = s[j];
		if (c === '\\' && q !== '`') {
			j++;
			continue;
		}
		if (c === q) return j + 1;
		if (c === '\n' && !multi) return j;
	}
	return s.length;
}

function scanMarkup(s: string, lang: Lang): Token[] {
	const out: Token[] = [];
	let i = 0;
	while (i < s.length) {
		if (s.startsWith('<!--', i)) {
			const end = s.indexOf('-->', i + 4);
			const stop = end === -1 ? s.length : end + 3;
			push(out, 'comment', s.slice(i, stop));
			i = stop;
		} else if (s[i] === '<' && /[A-Za-z/!?]/.test(s[i + 1] ?? '')) {
			// A tag: name, attributes (names as types, values as strings), closing bracket.
			let j = i + 1;
			if (s[j] === '/' || s[j] === '!' || s[j] === '?') j++;
			const name = /^[\w:.-]*/.exec(s.slice(j))![0];
			push(out, undefined, s.slice(i, j));
			push(out, 'keyword', name);
			j += name.length;
			while (j < s.length && s[j] !== '>') {
				const c = s[j];
				if (c === '"' || c === "'") {
					const end = stringEnd(s, j, c, true);
					push(out, 'string', s.slice(j, end));
					j = end;
				} else {
					const attr = /^[\w:@.-]+/.exec(s.slice(j));
					if (attr) {
						push(out, 'type', attr[0]);
						j += attr[0].length;
					} else {
						push(out, undefined, c);
						j++;
					}
				}
			}
			if (j < s.length) {
				push(out, undefined, '>');
				j++;
			}
			i = j;
		} else {
			const next = s.indexOf('<', i + 1);
			const stop = next === -1 ? s.length : next;
			push(out, undefined, s.slice(i, stop));
			i = stop;
		}
	}
	void lang;
	return out;
}

function scanCss(s: string, lang: Lang): Token[] {
	const out: Token[] = [];
	let depth = 0;
	let i = 0;
	while (i < s.length) {
		const c = s[i];
		if (s.startsWith('/*', i)) {
			const end = s.indexOf('*/', i + 2);
			const stop = end === -1 ? s.length : end + 2;
			push(out, 'comment', s.slice(i, stop));
			i = stop;
		} else if (c === '"' || c === "'") {
			const end = stringEnd(s, i, c, false);
			push(out, 'string', s.slice(i, end));
			i = end;
		} else if (c === '{') {
			depth++;
			push(out, undefined, c);
			i++;
		} else if (c === '}') {
			depth = Math.max(0, depth - 1);
			push(out, undefined, c);
			i++;
		} else if (c === '@') {
			const m = /^@[\w-]+/.exec(s.slice(i));
			push(out, 'keyword', m ? m[0] : c);
			i += m ? m[0].length : 1;
		} else if (c === '#' && /^#[\da-fA-F]{3,8}\b/.test(s.slice(i))) {
			const m = /^#[\da-fA-F]{3,8}\b/.exec(s.slice(i))!;
			push(out, 'number', m[0]);
			i += m[0].length;
		} else if (/\d/.test(c) || (c === '.' && /\d/.test(s[i + 1] ?? '') && !isIdentChar(s[i - 1]))) {
			const m = /^(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?/.exec(s.slice(i))!;
			push(out, 'number', m[0]);
			i += m[0].length;
		} else if (/[A-Za-z_-]/.test(c)) {
			const m = IDENT_DASH.exec(s.slice(i)) ?? [c];
			const word = m[0];
			const after = s.slice(i + word.length).match(/^\s*(\(|:)/);
			if (after && after[1] === '(') push(out, 'function', word);
			else if (depth > 0 && after && after[1] === ':') push(out, 'type', word);
			else if (depth === 0) push(out, word.startsWith('-') ? undefined : 'keyword', word);
			else push(out, undefined, word);
			i += word.length;
		} else {
			push(out, undefined, c);
			i++;
		}
	}
	void lang;
	return out;
}

function scanGeneric(s: string, lang: Lang): Token[] {
	const out: Token[] = [];
	const kw = wordSet(lang.kw, lang.ci);
	const ty = wordSet(lang.ty, lang.ci);
	const ident = lang.dash ? IDENT_DASH : IDENT;
	const lineComments = lang.lc ?? [];
	const blockComments = lang.bc ?? [];
	let i = 0;
	let atLineStart = true;

	scan: while (i < s.length) {
		const c = s[i];

		if (c === '\n') {
			push(out, undefined, c);
			i++;
			atLineStart = true;
			continue;
		}
		if (c === ' ' || c === '\t' || c === '\r') {
			push(out, undefined, c);
			i++;
			continue;
		}
		const lineStart = atLineStart;
		atLineStart = false;

		for (const lc of lineComments) {
			if (!s.startsWith(lc, i)) continue;
			if (lang.hashComment && lc === '#' && !lineStart && !/\s/.test(s[i - 1] ?? ' ')) continue;
			const nl = s.indexOf('\n', i);
			const stop = nl === -1 ? s.length : nl;
			push(out, 'comment', s.slice(i, stop));
			i = stop;
			continue scan;
		}
		for (const [open, close] of blockComments) {
			if (!s.startsWith(open, i)) continue;
			const end = s.indexOf(close, i + open.length);
			const stop = end === -1 ? s.length : end + close.length;
			push(out, 'comment', s.slice(i, stop));
			i = stop;
			continue scan;
		}

		if (lang.tq && (s.startsWith('"""', i) || s.startsWith("'''", i))) {
			const q = s.slice(i, i + 3);
			const end = s.indexOf(q, i + 3);
			const stop = end === -1 ? s.length : end + 3;
			push(out, 'string', s.slice(i, stop));
			i = stop;
			continue;
		}
		if (lang.mq?.includes(c)) {
			const end = stringEnd(s, i, c, true);
			push(out, 'string', s.slice(i, end));
			i = end;
			continue;
		}
		if (lang.q?.includes(c)) {
			if (c === "'" && lang.chars) {
				const m = CHAR_LIT.exec(s.slice(i, i + 14));
				if (m) {
					push(out, 'string', m[0]);
					i += m[0].length;
				} else {
					// A lifetime such as 'a or 'static.
					const life = /^'[A-Za-z_]\w*/.exec(s.slice(i));
					push(out, life ? 'type' : undefined, life ? life[0] : c);
					i += life ? life[0].length : 1;
				}
				continue;
			}
			const end = stringEnd(s, i, c, false);
			const text = s.slice(i, end);
			// JSON and YAML: a string followed by a colon is a key.
			const isKey = lang.key && /^\s*:/.test(s.slice(end, end + 40));
			push(out, isKey ? 'type' : 'string', text);
			i = end;
			continue;
		}

		if (lang.dollar && c === '$') {
			const m = /^\$(?:\{[^}\n]*\}|\w+|[@#?*!$-])/.exec(s.slice(i));
			if (m) {
				push(out, 'type', m[0]);
				i += m[0].length;
				continue;
			}
		}
		if (lang.at && c === '@' && /[A-Za-z_]/.test(s[i + 1] ?? '')) {
			const m = /^@\w+/.exec(s.slice(i))!;
			push(out, 'type', m[0]);
			i += m[0].length;
			continue;
		}

		if (/\d/.test(c) || (c === '.' && /\d/.test(s[i + 1] ?? '') && !isIdentChar(s[i - 1]))) {
			if (!isIdentChar(s[i - 1])) {
				const m = NUMBER.exec(s.slice(i, i + 64));
				if (m) {
					push(out, 'number', m[0]);
					i += m[0].length;
					continue;
				}
			}
		}

		const id = ident.exec(s.slice(i, i + 128));
		if (id) {
			const word = id[0];
			const key = lang.ci ? word.toLowerCase() : word;
			let kind: TokenKind | undefined;
			if (kw.has(key)) kind = 'keyword';
			else if (ty.has(key)) kind = 'type';
			else if (lang.key && /^\s*:(?!:)/.test(s.slice(i + word.length, i + word.length + 8)) && lang.dash) kind = 'type';
			else if (lang.call && s[i + word.length] === '(') kind = 'function';
			else if (lang.cap && /^[A-Z]/.test(word) && /[a-z]/.test(word)) kind = 'type';
			push(out, kind, word);
			i += word.length;
			continue;
		}

		push(out, undefined, c);
		i++;
	}
	return out;
}

/**
 * Colours [code] for the language named by a fence label.
 *
 * @param label - The text after the opening fence (`go`, `py`, `TypeScript`, anything).
 * @param code - Source text.
 * @returns Runs of text whose concatenation is exactly [code]; very large input comes back as one plain run.
 */
export function tokenize(label: string, code: string): Token[] {
	if (code.length > MAX_HIGHLIGHT_LENGTH) return [{ text: code }];
	const lang = LANGS[canonicalLanguage(label)];
	if (lang.mode === 'markup') return scanMarkup(code, lang);
	if (lang.mode === 'css') return scanCss(code, lang);
	return scanGeneric(code, lang);
}
