/*
 * Cove service worker: push notifications, and a copy of the app's own files so an installed app opens without a
 * connection.
 *
 * The copy is only a fallback. Every request goes to the network first, so nobody ever gets an old version while the
 * server answers. Only the start page and /assets are kept: never the API, uploads, messages or anything personal.
 *
 * What a push contains: {"type":"message","channel_id":"...","message_id":"...","unread":N}, encrypted for this
 * browser by the server (RFC 8291). Never message text, never a sender, never a chat name.
 *
 * Why the notification is generic ("New message"): chat keys exist only in the memory of the open app (the server
 * sends them over the WebSocket after sign-in; they are never written to storage), so this worker has nothing to
 * decrypt with. Showing the real text would need either keys at rest, which would weaken the encryption model, or
 * readable text in the push, which would hand it to the push service. The notification therefore only says that
 * something new arrived; clicking it opens the chat in the app, which then loads and decrypts as usual.
 *
 * The page keeps the localized wording in the Cache API (see cove-push-strings); this file stays plain JavaScript
 * with no build step so the browser can load it from the site root with the widest possible scope.
 */
(function (scope) {
	'use strict';

	var STRINGS_CACHE = 'cove-push-strings';
	var STRINGS_URL = '/cove-push-strings.json';
	var DEFAULT_STRINGS = {
		title: 'New message',
		body: 'Open Cove to read it.',
		bodyMany: '{n} new messages. Open Cove to read them.',
	};
	// Channel ids are server-generated; anything else is ignored rather than put into a URL.
	var CHANNEL_ID = /^[A-Za-z0-9_-]{1,128}$/;

	var APP_CACHE = 'cove-app';
	var SHELL_URL = '/index.html';
	// How long the start page may take before the kept copy is shown instead.
	var SLOW_START_MS = 4000;
	// The app's own pages (App.tsx). Anything else on this address is not ours to answer for.
	var APP_PAGE = /^\/((login|register|connect)\/?|join\/.*|app-sign-in.*)?$/;
	// Built files, icons, and the font and logo that live next to the start page.
	var ASSET_PATH = /^\/((assets|icons)\/[\w./-]+|[\w-]+\.(ttf|woff2|svg))$/;

	function openApp() {
		return scope.caches.open(APP_CACHE);
	}

	function keptFile(url) {
		return openApp()
			.then(function (cache) {
				return cache.match(url);
			})
			.catch(function () {
				return undefined;
			});
	}

	function keptShell() {
		return keptFile(SHELL_URL);
	}

	/** The start page: from the network, or the kept copy when that fails, is too slow or the server is down. */
	function startPage(request) {
		var network = scope.fetch(request);
		var slow = new Promise(function (resolve) {
			setTimeout(resolve, SLOW_START_MS);
		}).then(function () {
			return keptShell().then(function (kept) {
				return kept || network;
			});
		});
		return Promise.race([network, slow]).then(
			function (res) {
				if (res.status < 502 || res.status > 504) return res;
				return keptShell().then(function (kept) {
					return kept || res;
				});
			},
			function (err) {
				return keptShell().then(function (kept) {
					if (kept) return kept;
					throw err;
				});
			},
		);
	}

	/** One of the app's files: from the network (or the browser's own cache), kept for later, or the kept copy. */
	function appFile(request) {
		return scope.fetch(request).then(
			function (res) {
				if (res.status !== 200) {
					// The server is down, or was updated and dropped this file while its page is still open.
					return keptFile(request.url).then(function (kept) {
						return kept || res;
					});
				}
				var copy = res.clone();
				openApp()
					.then(function (cache) {
						return cache.match(request.url).then(function (had) {
							return had ? undefined : cache.put(request.url, copy);
						});
					})
					.catch(function () {});
				return res;
			},
			function (err) {
				return keptFile(request.url).then(function (kept) {
					if (kept) return kept;
					throw err;
				});
			},
		);
	}

	function handleFetch(event) {
		var request = event.request;
		if (request.method !== 'GET' || !scope.caches || request.headers.has('range')) return;
		var url = new URL(request.url);
		if (url.origin !== new URL(scope.registration.scope).origin) return;
		if (request.mode === 'navigate') {
			if (APP_PAGE.test(url.pathname)) event.respondWith(startPage(request));
		} else if (ASSET_PATH.test(url.pathname)) {
			event.respondWith(appFile(request));
		}
	}

	/**
	 * Keeps the version the page is running: first its files, then the start page, and only then drops the files of an
	 * older version, so the kept copy is complete at every moment.
	 */
	function keepApp(files) {
		var origin = new URL(scope.registration.scope).origin;
		var urls = files.filter(function (f) {
			return typeof f === 'string' && f.indexOf(origin + '/') === 0 && ASSET_PATH.test(new URL(f).pathname);
		});
		if (!scope.caches || urls.length === 0) return Promise.resolve();
		return Promise.all([openApp(), scope.fetch(SHELL_URL, { cache: 'no-cache' })]).then(function (got) {
			var cache = got[0];
			var shell = got[1];
			if (shell.status !== 200) return undefined;
			return Promise.all([shell.clone().text(), keptShell()])
				.then(function (r) {
					return r[1] ? r[1].text().then(function (old) { return [r[0], old]; }) : [r[0], null];
				})
				.then(function (r) {
					var entry = /\/assets\/main-[\w-]+\.js/.exec(r[0]);
					if (!entry) return undefined;
					// The server was updated after this page loaded. The kept page is old now: drop it, or a slow connection
					// would keep opening it. The new version is kept once it runs.
					if (urls.indexOf(origin + entry[0]) < 0) return cache.delete(SHELL_URL);
					return Promise.all(
						urls.map(function (u) {
							return cache.match(u).then(function (had) {
								if (had) return undefined;
								var kept = cache.add(u);
								// Only the files the start page itself names are needed to open at all.
								return r[0].indexOf(new URL(u).pathname) >= 0 ? kept : kept.catch(function () {});
							});
						}),
					)
						.then(function () {
							// A redirected answer may not be used for a page load, so the copy is a fresh response.
							return cache.put(SHELL_URL, new Response(r[0], { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
						})
						.then(function () {
							if (r[1] === r[0]) return undefined;
							return cache.keys().then(function (keys) {
								return Promise.all(
									keys.map(function (k) {
										var keep = k.url === origin + SHELL_URL || urls.indexOf(k.url) >= 0;
										return keep ? undefined : cache.delete(k);
									}),
								);
							});
						});
				});
		});
	}

	/** Reads the localized strings the page stored, falling back to English. */
	function loadStrings() {
		if (!scope.caches) return Promise.resolve(DEFAULT_STRINGS);
		return scope.caches
			.open(STRINGS_CACHE)
			.then(function (cache) {
				return cache.match(STRINGS_URL);
			})
			.then(function (res) {
				return res ? res.json() : null;
			})
			.then(function (stored) {
				var out = {};
				for (var k in DEFAULT_STRINGS) {
					out[k] = stored && typeof stored[k] === 'string' && stored[k] ? stored[k] : DEFAULT_STRINGS[k];
				}
				return out;
			})
			.catch(function () {
				return DEFAULT_STRINGS;
			});
	}

	/** Stores the localized strings sent by the page. */
	function saveStrings(strings) {
		if (!scope.caches) return Promise.resolve();
		var clean = {};
		for (var k in DEFAULT_STRINGS) {
			if (typeof strings[k] === 'string') clean[k] = strings[k].slice(0, 200);
		}
		return scope.caches.open(STRINGS_CACHE).then(function (cache) {
			return cache.put(
				STRINGS_URL,
				new Response(JSON.stringify(clean), { headers: { 'Content-Type': 'application/json' } }),
			);
		});
	}

	/** Parses a push into {channelId, messageId, unread}; anything unexpected becomes an empty wake-up. */
	function parsePush(event) {
		var data = null;
		try {
			data = event.data ? event.data.json() : null;
		} catch (e) {
			data = null;
		}
		var out = { channelId: '', messageId: '', unread: 1 };
		if (data && data.type === 'message' && typeof data.channel_id === 'string' && CHANNEL_ID.test(data.channel_id)) {
			out.channelId = data.channel_id;
			if (typeof data.message_id === 'string' && CHANNEL_ID.test(data.message_id)) out.messageId = data.message_id;
			if (typeof data.unread === 'number' && data.unread > 1 && data.unread < 1000) out.unread = Math.floor(data.unread);
		}
		return out;
	}

	function windowClients() {
		return scope.clients.matchAll({ type: 'window', includeUncontrolled: true });
	}

	function handlePush(event) {
		var wake = parsePush(event);
		return windowClients().then(function (list) {
			// A window the person is looking at needs no notification: the app is connected and shows the message.
			var focused = list.some(function (c) {
				return c.visibilityState === 'visible' && c.focused;
			});
			list.forEach(function (c) {
				c.postMessage({ type: 'cove-push-wake', channel_id: wake.channelId, message_id: wake.messageId });
			});
			if (focused) return undefined;
			return loadStrings().then(function (s) {
				var body = wake.unread > 1 ? s.bodyMany.replace('{n}', String(wake.unread)) : s.body;
				return scope.registration.showNotification(s.title, {
					body: body,
					// One notification per chat: a newer wake-up replaces the older one instead of stacking.
					tag: wake.channelId ? 'cove-chat-' + wake.channelId : 'cove-message',
					renotify: true,
					data: { channel_id: wake.channelId, message_id: wake.messageId },
				});
			});
		});
	}

	function handleClick(event) {
		var data = (event.notification && event.notification.data) || {};
		var channelId = typeof data.channel_id === 'string' && CHANNEL_ID.test(data.channel_id) ? data.channel_id : '';
		event.notification.close();
		return windowClients().then(function (list) {
			var target = list.length > 0 ? list[0] : null;
			if (target) {
				if (channelId) target.postMessage({ type: 'cove-open-chat', channel_id: channelId });
				return target.focus ? target.focus() : undefined;
			}
			var url = scope.registration.scope + (channelId ? '?chat=' + encodeURIComponent(channelId) : '');
			return scope.clients.openWindow(url);
		});
	}

	function handleMessage(event) {
		var msg = event.data;
		if (msg && msg.type === 'cove-push-strings' && msg.strings && typeof msg.strings === 'object') {
			event.waitUntil(saveStrings(msg.strings));
		} else if (msg && msg.type === 'cove-keep-app' && Array.isArray(msg.files)) {
			event.waitUntil(keepApp(msg.files).catch(function () {}));
		}
	}

	scope.addEventListener('install', function () {
		scope.skipWaiting();
	});
	scope.addEventListener('activate', function (event) {
		event.waitUntil(scope.clients.claim());
	});
	scope.addEventListener('fetch', handleFetch);
	scope.addEventListener('push', function (event) {
		event.waitUntil(handlePush(event));
	});
	scope.addEventListener('notificationclick', function (event) {
		event.waitUntil(handleClick(event));
	});
	scope.addEventListener('message', handleMessage);
	// The browser rotated or dropped the subscription: tell open windows so the app re-registers the new one (the
	// worker has no session of its own to do it with).
	scope.addEventListener('pushsubscriptionchange', function (event) {
		event.waitUntil(
			windowClients().then(function (list) {
				list.forEach(function (c) {
					c.postMessage({ type: 'cove-push-resubscribe' });
				});
			}),
		);
	});
})(self);
