import { describe, expect, it } from 'vitest';

import { appConnectUrl, parseAppAddress } from './app-address';
import { cancelTarget, isExpectedRedirect, parseConnectQuery } from './connect-request';

const good = {
	name: 'Boards',
	username: 'boards',
	redirect_uri: 'https://boards.example.com/cove/callback',
	state: 'state-0123456789abcdef',
	code_challenge: 'c'.repeat(43),
	code_challenge_method: 'S256',
};
const query = (over: Record<string, string> = {}, extra = '') => `?${new URLSearchParams({ ...good, ...over })}${extra}`;

describe('parseConnectQuery', () => {
	it('reads a request, with the optional parameters', () => {
		expect(parseConnectQuery(query())).toEqual(good);
		expect(parseConnectQuery(query({ scopes: 'messages.send members.read', description: 'x' }))?.scopes).toBe('messages.send members.read');
		for (const name of ['برنامه‌ها', '👨\u200d👩', '❤\ufe0f']) expect(parseConnectQuery(query({ name }))).not.toBeNull();
		expect(parseConnectQuery(query({ redirect_uri: 'http://localhost:3000/cb' }))).not.toBeNull();
	});

	it.each([
		['nothing', ''],
		['an unknown parameter', query({}, '&extra=1')],
		['a repeated parameter', query({}, '&name=Other')],
		['a repeated redirect', query({}, '&redirect_uri=https%3A%2F%2Fevil.example%2F')],
		['no state', query({ state: '' })],
		['no name', query({ name: '   ' })],
		['a long name', query({ name: 'x'.repeat(65) })],
		['a name that reorders text', query({ name: 'a\u202eb' })],
		['a zero width space', query({ name: 'Bo\u200bards' })],
		['only a blank letter', query({ name: '\u3164' })],
		['a braille blank', query({ name: '\u2800' })],
		['a soft hyphen', query({ name: 'Bo\u00adards' })],
		['a tag character', query({ name: 'Boards\u{e0041}' })],
		['a joiner at the end', query({ name: 'Boards\u200d' })],
		['a hidden description', query({ description: '\u2800' })],
		['plain http', query({ redirect_uri: 'http://boards.example.com/cb' })],
		['a script address', query({ redirect_uri: 'javascript:alert(1)' })],
		['a user name in the address', query({ redirect_uri: 'https://a@evil.example/cb' })],
		['a query in the address', query({ redirect_uri: 'https://boards.example.com/cb?x=1' })],
		['a letter outside ASCII in the host', query({ redirect_uri: 'https://b\u043eards.example.com/cb' })],
		['too long a query', query({ description: 'x'.repeat(9000) })],
	])('refuses %s', (_what, search) => {
		expect(parseConnectQuery(search)).toBeNull();
	});
});

describe('where the browser may go', () => {
	const request = parseConnectQuery(query())!;

	it('cancels to the redirect address with the state', () => {
		expect(cancelTarget(request)).toBe('https://boards.example.com/cove/callback?error=access_denied&state=state-0123456789abcdef');
	});

	it.each([
		['https://boards.example.com/cove/callback?code=c&state=state-0123456789abcdef', true],
		['https://evil.example/cove/callback?code=c&state=state-0123456789abcdef', false],
		['https://boards.example.com/other?code=c&state=state-0123456789abcdef', false],
		['https://boards.example.com/cove/callback?code=c&state=other', false],
		['https://boards.example.com/cove/callback?state=state-0123456789abcdef', false],
		['https://boards.example.com/cove/callback?code=c&state=state-0123456789abcdef&next=x', false],
		['javascript:alert(1)', false],
		['/cove/callback?code=c', false],
	])('%s -> %s', (target, ok) => {
		expect(isExpectedRedirect(target, request)).toBe(ok);
	});
});

describe('the address of an app server', () => {
	it.each([
		['boards.example.com', 'https://boards.example.com'],
		[' https://Boards.Example.com/ ', 'https://boards.example.com'],
		['boards.example.com:8443', 'https://boards.example.com:8443'],
		['b\u00fccher.example', 'https://xn--bcher-kva.example'],
		['http://localhost:3000', 'http://localhost:3000'],
		['http://127.0.0.1', 'http://127.0.0.1'],
		['http://[::1]:5', 'http://[::1]:5'],
		['', null],
		['http://boards.example.com', null],
		['ftp://boards.example.com', null],
		['javascript:alert(1)', null],
		['boards.example.com/app', null],
		['boards.example.com?x=1', null],
		['boards.example.com#x', null],
		['user@boards.example.com', null],
		['boards .example.com', null],
		['https://', null],
		['boards.example.com:99999', null],
		['evil.example\\@boards.example.com', null],
	])('%j -> %j', (input, origin) => {
		expect(parseAppAddress(input)).toBe(origin);
	});

	it('opens the connect path with this server, and only a plain path', () => {
		expect(appConnectUrl('https://b.example', '/cove/connect', 'https://chat.example')).toBe('https://b.example/cove/connect?server=https%3A%2F%2Fchat.example');
		for (const path of ['', '//evil.example', 'cove', '/a?b', '/a#b']) expect(appConnectUrl('https://b.example', path, 'https://chat.example')).toBeNull();
	});
});
