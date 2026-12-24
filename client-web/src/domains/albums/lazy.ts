import { createElement, useEffect, useSyncExternalStore } from 'react';

import type { AlbumViewsProps, Impl } from './load';

/**
 * All there is of files sent together in the entry chunk. The rest (rows, grid, drop areas, send window, sending and
 * their words) is one chunk: asked for when a drag starts or a chat has such a message.
 */
let impl: Impl | null = null;
let loading: Promise<Impl> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function loadAlbums(): Promise<Impl> {
	loading ??= import('./load')
		.then(async (m) => {
			await m.impl.ready();
			impl = m.impl;
			impl.subscribe(notify);
			notify();
			return impl;
		})
		.catch((err: unknown) => {
			loading = null;
			throw err;
		});
	return loading;
}

/** Loads it for a list that holds such a message, so that the list is first drawn with its rows already joined. */
export async function loadForList(messages: { group_id?: string }[]): Promise<void> {
	if (messages.some((m) => m.group_id)) await loadAlbums().catch(() => {});
}

/** The chunk, once it is here. */
export const albums = () => impl;

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => void listeners.delete(listener);
};

/** Reads from the chunk and follows it. `select` must return the same value while nothing changed. */
export function useAlbums<T>(select: (impl: Impl | null) => T): T {
	return useSyncExternalStore(subscribe, () => select(impl));
}

export function Albums(props: AlbumViewsProps) {
	const View = useAlbums((i) => i?.View);
	useEffect(() => {
		if (!View) void loadAlbums().catch(() => {});
	}, [View]);
	if (View) return createElement(View, props);
	return props.part === 'body' ? createElement('div', { className: 'h-[200px] w-full' }) : null;
}
