/** What the index knows about one stored tile. */
export interface TileMeta {
	/** Bytes of the stored image. */
	size: number;
	/** Epoch milliseconds the tile was last used (read or written); the oldest are evicted first. */
	used: number;
	/** Epoch milliseconds the tile was downloaded. */
	saved: number;
	/** Seconds the tile stays fresh, from the server's `Cache-Control: max-age`. */
	maxAge: number;
}

/**
 * The bookkeeping of the persistent tile cache: which tiles are stored, how big they are and when each was last used.
 * It holds no image data. `evict` names the least recently used tiles to remove until the total is within the cap.
 */
export class TileIndex {
	private readonly entries = new Map<string, TileMeta>();
	private bytes = 0;

	/** Total bytes of all stored tiles. */
	get total(): number {
		return this.bytes;
	}

	get count(): number {
		return this.entries.size;
	}

	get(key: string): TileMeta | undefined {
		return this.entries.get(key);
	}

	/** Whether the tile is stored and still within its max age. */
	isFresh(key: string, now: number): boolean {
		const m = this.entries.get(key);
		return !!m && now - m.saved < m.maxAge * 1000;
	}

	/** Marks a tile as used now. */
	touch(key: string, now: number): void {
		const m = this.entries.get(key);
		if (m) m.used = now;
	}

	/** Adds or replaces a tile. */
	put(key: string, meta: TileMeta): void {
		const old = this.entries.get(key);
		if (old) this.bytes -= old.size;
		this.entries.set(key, meta);
		this.bytes += meta.size;
	}

	remove(key: string): void {
		const old = this.entries.get(key);
		if (!old) return;
		this.bytes -= old.size;
		this.entries.delete(key);
	}

	/**
	 * Removes the least recently used tiles from the index until the total is at most [capBytes], and returns their keys so
	 * the caller can delete the images. The tile just written is never removed by its own insert.
	 */
	evict(capBytes: number, keep?: string): string[] {
		if (this.bytes <= capBytes) return [];
		const order = [...this.entries.entries()].filter(([k]) => k !== keep).sort((a, b) => a[1].used - b[1].used);
		const removed: string[] = [];
		for (const [key] of order) {
			if (this.bytes <= capBytes) break;
			this.remove(key);
			removed.push(key);
		}
		return removed;
	}

	clear(): void {
		this.entries.clear();
		this.bytes = 0;
	}

	toJSON(): Record<string, TileMeta> {
		return Object.fromEntries(this.entries);
	}

	/** Rebuilds an index from {@link toJSON}; entries that do not look right are dropped. */
	static from(raw: unknown): TileIndex {
		const idx = new TileIndex();
		if (!raw || typeof raw !== 'object') return idx;
		for (const [key, v] of Object.entries(raw as Record<string, Partial<TileMeta>>)) {
			if (v && Number.isFinite(v.size) && Number.isFinite(v.used) && Number.isFinite(v.saved) && Number.isFinite(v.maxAge)) {
				idx.put(key, { size: v.size!, used: v.used!, saved: v.saved!, maxAge: v.maxAge! });
			}
		}
		return idx;
	}
}
