import { afterEach, describe, expect, it } from 'vitest';
import { setPendingLink } from './link-path';
import { postAuthTarget } from './post-auth-target';

describe('postAuthTarget', () => {
	it('returns to an invite link opened while signed out', () => {
		expect(postAuthTarget({ from: { pathname: '/join/abc123' } })).toBe('/join/abc123');
	});
	it('goes to the app root for anything else', () => {
		expect(postAuthTarget(null)).toBe('/');
		expect(postAuthTarget(undefined)).toBe('/');
		expect(postAuthTarget({ from: { pathname: '/' } })).toBe('/');
		expect(postAuthTarget({ from: { pathname: '/join/' } })).toBe('/');
		expect(postAuthTarget({ from: { pathname: '/join/a/b' } })).toBe('/');
		expect(postAuthTarget({ from: { pathname: '//evil.example/join/x' } })).toBe('/');
	});
});

describe('returning to the app connection page', () => {
	afterEach(() => sessionStorage.clear());

	it('keeps the whole address, also when signing in left the page', () => {
		const from = { pathname: '/connect/app', search: '?name=Boards&state=s' };
		expect(postAuthTarget({ from })).toBe('/connect/app?name=Boards&state=s');
		setPendingLink('/connect/app?name=Boards&state=s');
		expect(postAuthTarget(null)).toBe('/connect/app?name=Boards&state=s');
	});

	it('takes nothing but this path with a query, up to a length', () => {
		for (const path of ['/connect', '/connect?x=1', '/connect/app', '/connect/apps?x=1', '//evil.example/connect/app?x=1', 'https://evil.example/connect/app?x=1', `/connect/app?x=${'a'.repeat(9000)}`, '/connect/app?x=1#y']) {
			sessionStorage.setItem('cove_link', path);
			expect(postAuthTarget(null)).toBe('/');
		}
		expect(postAuthTarget({ from: { pathname: '/connect/app', search: '' } })).toBe('/');
	});
});
