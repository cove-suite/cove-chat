/** Small least-recently-used cache backed by a Map (insertion order is the recency order). */
export class LRU<K, V> {
	private readonly map = new Map<K, V>();
	private readonly max: number;

	/** @param max - Most entries kept; the least recently used one is dropped first. */
	constructor(max: number) {
		this.max = max;
	}

	get size(): number {
		return this.map.size;
	}

	get(key: K): V | undefined {
		const v = this.map.get(key);
		if (v === undefined) return undefined;
		this.map.delete(key);
		this.map.set(key, v);
		return v;
	}

	has(key: K): boolean {
		return this.map.has(key);
	}

	set(key: K, value: V): void {
		this.map.delete(key);
		this.map.set(key, value);
		if (this.map.size > this.max) {
			const oldest = this.map.keys().next();
			if (!oldest.done) this.map.delete(oldest.value);
		}
	}

	clear(): void {
		this.map.clear();
	}
}
