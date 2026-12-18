import { describe, expect, it } from 'vitest';

import { canonicalLanguage, MAX_HIGHLIGHT_LENGTH, tokenize } from './tokenizer';
import type { Token, TokenKind } from './types';

const kinds = (label: string, code: string): [string, TokenKind | undefined][] => tokenize(label, code).map((t) => [t.text, t.kind]);
const find = (tokens: Token[], text: string) => tokens.find((t) => t.text === text)?.kind;
const join = (tokens: Token[]) => tokens.map((t) => t.text).join('');

const SAMPLES: Record<string, string> = {
	go: 'func retry(n int, fn func() error) error {\n\tfor i := 0; ; i++ {\n\t\ts := `raw\nstring`\n\t\t// c\n\t}\n}',
	python: 'import csv\n@dec\ndef load(p):\n    """doc\n    more"""\n    return [float(r["ms"]) for r in x]  # c\n',
	rust: "fn main<'a>(x: &'a str) -> char { let c = 'x'; /* c */ 0x1F }",
	js: 'const a = `t ${x}`; // c\nfunction f(x: number): Promise<void> { return new Foo(1.5e3) }',
	sql: "SELECT count(*) FROM users WHERE name = 'x' -- c\n;",
	bash: 'echo "$HOME" # c\nif [ -f ${x} ]; then ls -la; fi',
	json: '{"a": [1, 2.5, true, null], "b": "x"}',
	yaml: 'a: 1\nb:\n  - x # c\n  - "y"\n',
	html: '<!-- c --><div class="a" id=\'b\'>hi <b>x</b></div>',
	css: '/* c */ a:hover { color: #fff; margin: 0 1.5rem; width: calc(1px + 2%); }',
	c: '#include <stdio.h>\nint main(void) { printf("%d\\n", 1); return 0; }',
	unknown: 'let x = 1; // done\n"unterminated',
};

describe('canonicalLanguage', () => {
	it('maps aliases and falls back to generic', () => {
		expect(canonicalLanguage('py')).toBe('python');
		expect(canonicalLanguage('Golang')).toBe('go');
		expect(canonicalLanguage('sh')).toBe('bash');
		expect(canonicalLanguage('shell')).toBe('bash');
		expect(canonicalLanguage('yml')).toBe('yaml');
		expect(canonicalLanguage('TS')).toBe('js');
		expect(canonicalLanguage('tsx')).toBe('js');
		expect(canonicalLanguage('c++')).toBe('c');
		expect(canonicalLanguage('c#')).toBe('csharp');
		expect(canonicalLanguage('brainfuck')).toBe('generic');
	});
});

describe('tokenize', () => {
	it('never loses or changes a character', () => {
		for (const [lang, code] of Object.entries(SAMPLES)) expect(join(tokenize(lang, code))).toBe(code);
	});

	it('colours Go like the design', () => {
		const t = tokenize('go', 'func retry(n int) error {\n\t// wait\n\ttime.Sleep(time.Duration(1<<i) * 2)\n}');
		expect(find(t, 'func')).toBe('keyword');
		expect(find(t, 'retry')).toBe('function');
		expect(find(t, 'int')).toBe('type');
		expect(find(t, 'error')).toBe('type');
		expect(find(t, '// wait')).toBe('comment');
		expect(find(t, 'Sleep')).toBe('function');
		expect(find(t, 'Duration')).toBe('function');
		expect(find(t, '2')).toBe('number');
	});

	it('handles Python strings, triple quotes and decorators', () => {
		const t = tokenize('py', '@dec\ndef f():\n    """a\n b"""\n    return "x"  # hi');
		expect(find(t, '@dec')).toBe('type');
		expect(find(t, 'def')).toBe('keyword');
		expect(find(t, 'f')).toBe('function');
		expect(find(t, '"""a\n b"""')).toBe('string');
		expect(find(t, '# hi')).toBe('comment');
	});

	it('tells Rust lifetimes from char literals', () => {
		const t = tokenize('rust', "fn f<'a>(x: &'a str) { let c = 'x'; }");
		expect(find(t, "'a")).toBe('type');
		expect(find(t, "'x'")).toBe('string');
		expect(find(t, 'str')).toBe('type');
	});

	it('colours JSON keys apart from values', () => {
		const t = tokenize('json', '{"a": "b", "n": 12, "ok": true}');
		expect(find(t, '"a"')).toBe('type');
		expect(find(t, '"b"')).toBe('string');
		expect(find(t, '12')).toBe('number');
		expect(find(t, 'true')).toBe('keyword');
	});

	it('colours YAML keys and comments', () => {
		const t = tokenize('yml', 'name: cove # app\nports:\n  - 80');
		expect(find(t, 'name')).toBe('type');
		expect(find(t, '# app')).toBe('comment');
		expect(find(t, '80')).toBe('number');
	});

	it('colours HTML tags, attributes and comments', () => {
		const t = tokenize('html', '<!-- x --><a href="/y">go</a>');
		expect(find(t, '<!-- x -->')).toBe('comment');
		expect(find(t, 'a')).toBe('keyword');
		expect(find(t, 'href')).toBe('type');
		expect(find(t, '"/y"')).toBe('string');
	});

	it('colours CSS', () => {
		const t = tokenize('css', 'a { color: #fff; margin: 1.5rem; }');
		expect(find(t, 'color')).toBe('type');
		expect(find(t, '#fff')).toBe('number');
		expect(find(t, '1.5rem')).toBe('number');
	});

	it('colours SQL keywords whatever their case', () => {
		const t = tokenize('sql', "select Count(*) from t where a = 'x' -- c");
		expect(find(t, 'select')).toBe('keyword');
		expect(find(t, 'Count')).toBe('function');
		expect(find(t, "'x'")).toBe('string');
		expect(find(t, '-- c')).toBe('comment');
	});

	it('colours shell variables and only treats # as a comment after a space', () => {
		const t = tokenize('bash', 'echo "$HOME" a#b # real');
		expect(find(t, 'echo')).toBe('keyword');
		expect(find(t, '# real')).toBe('comment');
		expect(kinds('bash', 'x=a#b')).toEqual([['x=a#b', undefined]]);
		expect(find(tokenize('bash', 'echo $HOME'), '$HOME')).toBe('type');
	});

	it('uses the generic fallback for unknown languages', () => {
		const t = tokenize('whatever', 'if x { return 42 } // ok');
		expect(find(t, 'if')).toBe('keyword');
		expect(find(t, '42')).toBe('number');
		expect(find(t, '// ok')).toBe('comment');
	});

	it('does not colour numbers inside identifiers', () => {
		expect(kinds('js', 'a1 = 2')).toEqual([
			['a1 = ', undefined],
			['2', 'number'],
		]);
	});

	it('leaves huge input plain', () => {
		const big = 'x'.repeat(MAX_HIGHLIGHT_LENGTH + 1);
		expect(tokenize('js', big)).toEqual([{ text: big }]);
	});
});
