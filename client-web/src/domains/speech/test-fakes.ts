/** An in-memory Cache API, which jsdom lacks. */
export function fakeCaches(quota = false) {
	const files = new Map<string, Uint8Array>();
	const cache = {
		match: async (url: string) => (files.has(url) ? {} : undefined),
		put: async (url: string, res: Response) => {
			if (quota) throw new DOMException('full', 'QuotaExceededError');
			files.set(url, new Uint8Array(await res.arrayBuffer()));
		},
		delete: async (url: string) => files.delete(url),
		keys: async () => [...files.keys()].map((url) => ({ url })),
	};
	return { files, caches: { open: async () => cache } };
}
