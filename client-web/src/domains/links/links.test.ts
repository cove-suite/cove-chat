import { beforeEach, describe, expect, it, vi } from 'vitest';

import { postAuthTarget } from '@/lib/post-auth-target';
import { setPendingLink } from '@/lib/link-path';
import { isPhone, offersApp } from './choice';
import { appLinkUrl, parseLinkPath } from './parse';
import { inAppLinkPath } from './use-chat-links';
import ar from './strings/ar.json';
import en from './strings/en.json';
import fa from './strings/fa.json';
import ru from './strings/ru.json';
import tr from './strings/tr.json';

beforeEach(() => sessionStorage.clear());

describe('parseLinkPath', () => {
	it.each([
		['/c/abc', { channelId: 'abc', messageId: undefined, call: false }],
		['/c/a-B_9/m/x1', { channelId: 'a-B_9', messageId: 'x1', call: false }],
		['/c/abc/call', { channelId: 'abc', messageId: undefined, call: true }],
		[`/c/${'a'.repeat(128)}`, { channelId: 'a'.repeat(128), messageId: undefined, call: false }],
	])('reads %s', (path, link) => expect(parseLinkPath(path)).toEqual(link));

	it.each([
		'/', '/c', '/c/', '/c/a/', '/c/a/m', '/c/a/m/', '/c/a/m/b/c', '/c/a/x', '/c/a/call/', '/c/a.b', '/c/a%20b', '/c/a b',
		'/C/a', '//c/a', '/x/c/a', '/c/a?x=1', `/c/${'a'.repeat(129)}`,
	])('refuses %s', (path) => expect(parseLinkPath(path)).toBeNull());

	it('builds the address for the app', () => {
		expect(appLinkUrl('https://chat.example.com', '/c/a/call')).toBe('cove://open?server=https%3A%2F%2Fchat.example.com&path=%2Fc%2Fa%2Fcall');
	});
});

describe('after signing in', () => {
	it('returns to a chat link, and to nothing that only looks like one', () => {
		expect(postAuthTarget({ from: { pathname: '/c/a/m/b' } })).toBe('/c/a/m/b');
		expect(postAuthTarget({ from: { pathname: '//evil.example/c/a' } })).toBe('/');
		expect(postAuthTarget({ from: { pathname: '/c/a/evil' } })).toBe('/');
	});

	it('uses the kept link when the state was lost', () => {
		setPendingLink('/c/a/call');
		expect(postAuthTarget(null)).toBe('/c/a/call');
		expect(postAuthTarget({ from: { pathname: '/join/x' } })).toBe('/join/x');
		setPendingLink(null);
		expect(postAuthTarget(null)).toBe('/');
	});

	it('ignores a kept value that is not a link', () => {
		sessionStorage.setItem('cove_link', 'https://evil.example/');
		expect(postAuthTarget(null)).toBe('/');
	});
});

describe('the choice page', () => {
	const at = { wails: false, installed: false, phone: false, signedIn: false, choice: null };

	it.each([
		['a phone, signed in', { phone: true, signedIn: true }, true],
		['a phone, signed out', { phone: true }, true],
		['a computer, signed out', {}, true],
		['a computer, signed in', { signedIn: true }, false],
		['the desktop app', { wails: true, phone: true }, false],
		['an installed web app', { installed: true, phone: true }, false],
		['after "continue in the browser" was remembered', { phone: true, choice: 'browser' as const }, false],
		['after "the app" was remembered', { phone: true, choice: 'app' as const }, true],
	])('%s', (_name, over, shown) => expect(offersApp({ ...at, ...over })).toBe(shown));

	it('knows a phone', () => {
		expect(isPhone('Mozilla/5.0 (Linux; Android 14) AppleWebKit Mobile Safari')).toBe(true);
		expect(isPhone('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true);
		expect(isPhone('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);
		expect(isPhone('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Mobile/15E148')).toBe(false);
	});
});

describe('a link clicked in a message', () => {
	const click = (href: string, init: MouseEventInit = {}, inMessage = true) => {
		document.body.innerHTML = `<div ${inMessage ? 'data-msg-id="m"' : ''}><a href="${href}" target="_blank"><span>x</span></a></div>`;
		const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
		const seen = vi.fn();
		document.body.addEventListener('click', (e) => {
			seen(inAppLinkPath(e as MouseEvent, 'https://chat.example.com'));
			e.preventDefault();
		}, { once: true });
		document.querySelector('span')!.dispatchEvent(event);
		return seen.mock.calls[0][0] as string | null;
	};

	it('opens a link to this server in place', () => {
		expect(click('https://chat.example.com/c/a/m/b')).toBe('/c/a/m/b');
		expect(click(`${window.location.origin}/c/a`)).toBe('/c/a');
	});

	it.each([
		['another server', 'https://other.example/c/a', {}],
		['not a link path', 'https://chat.example.com/c/a/x', {}],
		['a query', 'https://chat.example.com/c/a?x=1', {}],
		['another page', 'https://chat.example.com/docs', {}],
		['ctrl', 'https://chat.example.com/c/a', { ctrlKey: true }],
		['meta', 'https://chat.example.com/c/a', { metaKey: true }],
		['shift', 'https://chat.example.com/c/a', { shiftKey: true }],
		['middle button', 'https://chat.example.com/c/a', { button: 1 }],
	])('leaves %s alone', (_name, href, init) => expect(click(href, init)).toBeNull());

	it('only looks inside messages', () => expect(click('https://chat.example.com/c/a', {}, false)).toBeNull());
});

describe('link strings', () => {
	const keys = (file: { links: Record<string, string> }) => Object.keys(file.links).filter((k) => !/_(zero|two|few|many)$/.test(k)).sort();
	it.each([['fa', fa], ['ar', ar], ['ru', ru], ['tr', tr]] as const)('%s has the same keys as English', (_name, file) => {
		expect(keys(file)).toEqual(keys(en));
	});
});
