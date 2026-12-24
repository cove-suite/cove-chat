// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The service worker is a plain script in `public/` (no build step), so the tests run the real file against a mock of
 * the worker scope: events are dispatched to the listeners it registered.
 */
const SOURCE = readFileSync(join(__dirname, '../../../public/cove-sw.js'), 'utf8');

type Listener = (event: any) => void;

interface FakeClient {
	visibilityState: 'visible' | 'hidden';
	focused: boolean;
	postMessage: ReturnType<typeof vi.fn>;
	focus: ReturnType<typeof vi.fn>;
}

function client(visible: boolean, focused: boolean): FakeClient {
	return {
		visibilityState: visible ? 'visible' : 'hidden',
		focused,
		postMessage: vi.fn(),
		focus: vi.fn().mockResolvedValue(undefined),
	};
}

function setup(clients: FakeClient[] = []) {
	const listeners: Record<string, Listener> = {};
	const store = new Map<string, Response>();
	const showNotification = vi.fn().mockResolvedValue(undefined);
	const openWindow = vi.fn().mockResolvedValue(undefined);
	const self = {
		addEventListener: (type: string, fn: Listener) => {
			listeners[type] = fn;
		},
		skipWaiting: vi.fn(),
		clients: {
			claim: vi.fn().mockResolvedValue(undefined),
			matchAll: vi.fn().mockResolvedValue(clients),
			openWindow,
		},
		registration: { scope: 'https://chat.example.org/', showNotification },
		caches: {
			open: async () => ({
				match: async (url: string) => store.get(url)?.clone(),
				put: async (url: string, res: Response) => {
					store.set(url, res);
				},
			}),
		},
	};
	new Function('self', 'Response', SOURCE)(self, Response);

	/** Dispatches an event and waits for what the worker handed to `waitUntil`. */
	const fire = async (type: string, event: Record<string, unknown>) => {
		const waits: Promise<unknown>[] = [];
		listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
		await Promise.all(waits);
	};
	const push = (payload: unknown, raw?: string) =>
		fire('push', {
			data: { json: () => (raw !== undefined ? JSON.parse(raw) : payload) },
		});
	return { listeners, self, fire, push, showNotification, openWindow, clients };
}

describe('cove-sw.js', () => {
	beforeEach(() => vi.clearAllMocks());

	it('registers its handlers and takes control straight away', async () => {
		const sw = setup();
		expect(Object.keys(sw.listeners).sort()).toEqual(['activate', 'fetch', 'install', 'message', 'notificationclick', 'push', 'pushsubscriptionchange']);
		sw.listeners.install({});
		expect(sw.self.skipWaiting).toHaveBeenCalled();
		await sw.fire('activate', {});
		expect(sw.self.clients.claim).toHaveBeenCalled();
	});

	describe('the copy that opens without a connection', () => {
		const O = 'https://chat.example.org';
		const page = (v: string) => `<!doctype html><script src="/assets/main-${v}.js"></script>`;

		/** A worker with a working cache and a server that can go away. */
		function app() {
			const sw = setup();
			const kept = new Map<string, Response>();
			const key = (k: string | Request) => new URL(typeof k === 'string' ? k : k.url, O).href;
			const server = { up: true, version: 'one', status: 200, files: 200 };
			const fetched = vi.fn(async (input: string | { url: string }) => {
				const url = new URL(typeof input === 'string' ? input : input.url, O);
				if (!server.up) throw new TypeError('offline');
				if (url.pathname.startsWith('/assets/')) return new Response(`file ${url.pathname}`, { status: server.files });
				return new Response(page(server.version), { status: server.status });
			});
			const cache = {
				match: async (k: string) => kept.get(key(k))?.clone(),
				put: async (k: string, r: Response) => void kept.set(key(k), r),
				add: async (k: string) => void kept.set(key(k), await fetched(k)),
				keys: async () => [...kept.keys()].map((url) => ({ url })),
				delete: async (k: string | { url: string }) => kept.delete(key(typeof k === 'string' ? k : k.url)),
			};
			Object.assign(sw.self, { fetch: fetched, caches: { open: async () => cache } });
			const get = (path: string, extra: Record<string, unknown> = {}) => {
				const respondWith = vi.fn();
				sw.listeners.fetch({ request: { method: 'GET', url: new URL(path, O).href, mode: 'cors', headers: new Headers(), ...extra }, respondWith });
				return respondWith.mock.calls[0]?.[0] as Promise<Response> | undefined;
			};
			const open = (path = '/') => get(path, { mode: 'navigate' });
			const keep = (...files: string[]) => sw.fire('message', { data: { type: 'cove-keep-app', files: files.map((f) => O + f) } });
			return { server, kept, get, open, keep };
		}

		it('opens the kept start page and files when the server cannot be reached', async () => {
			const a = app();
			await a.keep('/assets/main-one.js');
			a.server.up = false;
			expect(await (await a.open('/join/abc'))!.text()).toBe(page('one'));
			expect(await (await a.get('/assets/main-one.js'))!.text()).toBe('file /assets/main-one.js');
		});

		it('always prefers the server, so an update shows at once', async () => {
			const a = app();
			await a.keep('/assets/main-one.js');
			a.server.version = 'two';
			expect(await (await a.open())!.text()).toBe(page('two'));
		});

		it('shows the kept page while the server restarts', async () => {
			const a = app();
			await a.keep('/assets/main-one.js');
			a.server.status = 502;
			expect((await a.open())!.status).toBe(200);
			a.server.files = 502;
			expect(await (await a.get('/assets/main-one.js'))!.text()).toBe('file /assets/main-one.js');
		});

		it('drops the old version only once the new one is complete', async () => {
			const a = app();
			await a.keep('/assets/main-one.js');
			a.server.version = 'two';
			await a.keep('/assets/main-one.js'); // the old page is still open: its files stay, but it is not opened again
			expect([...a.kept.keys()]).toEqual([`${O}/assets/main-one.js`]);
			await a.keep('/assets/main-two.js');
			expect([...a.kept.keys()].sort()).toEqual([`${O}/assets/main-two.js`, `${O}/index.html`]);
		});

		it('never touches the API, server pages, uploads, partial or foreign requests', () => {
			const a = app();
			expect(a.open('/api/auth/sso/start')).toBeUndefined();
			expect(a.open('/file.pdf')).toBeUndefined();
			expect(a.open('/healthz')).toBeUndefined();
			expect(a.open('/grafana/')).toBeUndefined();
			expect(a.get('/api/channels')).toBeUndefined();
			expect(a.get('/uploads/x.png')).toBeUndefined();
			expect(a.get('https://elsewhere.example/assets/a.js')).toBeUndefined();
			expect(a.get('/assets/a.js', { method: 'POST' })).toBeUndefined();
			expect(a.get('/assets/a.mp3', { headers: new Headers({ range: 'bytes=0-' }) })).toBeUndefined();
		});
	});

	it('shows a generic notification for a message wake-up, without any content', async () => {
		const sw = setup();
		await sw.push({ type: 'message', channel_id: 'chan-1', message_id: 'm-9', unread: 1 });
		expect(sw.showNotification).toHaveBeenCalledTimes(1);
		const [title, options] = sw.showNotification.mock.calls[0];
		expect(title).toBe('New message');
		expect(options.body).toBe('Open Cove to read it.');
		expect(options.tag).toBe('cove-chat-chan-1');
		expect(options.renotify).toBe(true);
		expect(options.data).toEqual({ channel_id: 'chan-1', message_id: 'm-9' });
		// Nothing but the ids rides along.
		expect(JSON.stringify([title, options])).not.toMatch(/ciphertext|sender|username/i);
	});

	it('names the number of messages when several arrived', async () => {
		const sw = setup();
		await sw.push({ type: 'message', channel_id: 'chan-1', message_id: 'm-9', unread: 4 });
		expect(sw.showNotification.mock.calls[0][1].body).toBe('4 new messages. Open Cove to read them.');
	});

	it('uses the wording the page stored, in its language', async () => {
		const sw = setup();
		await sw.fire('message', {
			data: { type: 'cove-push-strings', strings: { title: 'Yeni mesaj', body: "Okumak için Cove'u açın.", bodyMany: '{n} yeni mesaj.' } },
		});
		await sw.push({ type: 'message', channel_id: 'c1', unread: 3 });
		const [title, options] = sw.showNotification.mock.calls[0];
		expect(title).toBe('Yeni mesaj');
		expect(options.body).toBe('3 yeni mesaj.');
	});

	it('ignores strings of the wrong shape and keeps the English default', async () => {
		const sw = setup();
		await sw.fire('message', { data: { type: 'cove-push-strings', strings: { title: 42, body: '' } } });
		await sw.push({ type: 'message', channel_id: 'c1' });
		expect(sw.showNotification.mock.calls[0][0]).toBe('New message');
		expect(sw.showNotification.mock.calls[0][1].body).toBe('Open Cove to read it.');
	});

	it('shows a plain notification, with no chat, for a push it cannot read', async () => {
		for (const bad of [{ type: 'other' }, { type: 'message', channel_id: '../../evil?x=1' }, null]) {
			const sw = setup();
			await sw.push(bad);
			expect(sw.showNotification).toHaveBeenCalledTimes(1); // browsers require a visible notification per push
			expect(sw.showNotification.mock.calls[0][1].data).toEqual({ channel_id: '', message_id: '' });
			expect(sw.showNotification.mock.calls[0][1].tag).toBe('cove-message');
		}
		const sw = setup();
		await sw.fire('push', { data: { json: () => { throw new Error('not json'); } } });
		expect(sw.showNotification).toHaveBeenCalledTimes(1);
		const noData = setup();
		await noData.fire('push', { data: null });
		expect(noData.showNotification).toHaveBeenCalledTimes(1);
	});

	it('skips the notification when a window is focused, and tells the windows instead', async () => {
		const focused = client(true, true);
		const background = client(false, false);
		const sw = setup([focused, background]);
		await sw.push({ type: 'message', channel_id: 'chan-1', message_id: 'm-9' });
		expect(sw.showNotification).not.toHaveBeenCalled();
		expect(focused.postMessage).toHaveBeenCalledWith({ type: 'cove-push-wake', channel_id: 'chan-1', message_id: 'm-9' });
		expect(background.postMessage).toHaveBeenCalled();
	});

	it('still notifies when windows are open but hidden or unfocused', async () => {
		const sw = setup([client(false, false), client(true, false)]);
		await sw.push({ type: 'message', channel_id: 'chan-1' });
		expect(sw.showNotification).toHaveBeenCalledTimes(1);
	});

	describe('notificationclick', () => {
		const click = (sw: ReturnType<typeof setup>, data: unknown) => {
			const close = vi.fn();
			return sw.fire('notificationclick', { notification: { data, close } }).then(() => close);
		};

		it('focuses an open window and asks it to open the chat', async () => {
			const win = client(false, false);
			const sw = setup([win]);
			const close = await click(sw, { channel_id: 'chan-1' });
			expect(close).toHaveBeenCalled();
			expect(win.postMessage).toHaveBeenCalledWith({ type: 'cove-open-chat', channel_id: 'chan-1' });
			expect(win.focus).toHaveBeenCalled();
			expect(sw.openWindow).not.toHaveBeenCalled();
		});

		it('opens the app on the chat when no window is open', async () => {
			const sw = setup([]);
			await click(sw, { channel_id: 'chan-1' });
			expect(sw.openWindow).toHaveBeenCalledWith('https://chat.example.org/?chat=chan-1');
		});

		it('opens the app without a chat for a notification that has none', async () => {
			const sw = setup([]);
			await click(sw, {});
			expect(sw.openWindow).toHaveBeenCalledWith('https://chat.example.org/');
		});

		it('never puts a malformed channel id in the address', async () => {
			const sw = setup([]);
			await click(sw, { channel_id: 'x&evil=1' });
			expect(sw.openWindow).toHaveBeenCalledWith('https://chat.example.org/');
		});
	});

	it('asks open windows to register again when the browser rotates the subscription', async () => {
		const win = client(true, true);
		const sw = setup([win]);
		await sw.fire('pushsubscriptionchange', {});
		expect(win.postMessage).toHaveBeenCalledWith({ type: 'cove-push-resubscribe' });
	});
});
