import { create } from 'zustand';

export interface OutItem {
	id: string;
	file: File;
	asDocument: boolean;
	/** Place in the group; kept by a retry. */
	pos: number;
	status: 'uploading' | 'sent' | 'failed';
	/** Set once the upload has ended. */
	fileId?: string;
	/** An object URL of a picture or video, for the tile while it is on its way. */
	url?: string;
	width?: number;
	height?: number;
}

/** Files on their way into one message (or one file sent on its own). */
export interface OutBatch {
	id: string;
	channelId: string;
	/** Missing when the file goes out as an ordinary message. */
	groupId?: string;
	caption?: string;
	createdAt: string;
	items: OutItem[];
}

/** Files the send window is showing for one chat. */
export interface Picked {
	id: string;
	file: File;
	asDocument: boolean;
}

interface OutboxState {
	batches: OutBatch[];
	/** 0 to 100 by item id; apart from the batches so the message list is not rebuilt on every step. */
	progress: Record<string, number>;
	picked: Record<string, Picked[]>;
	add: (batch: OutBatch) => void;
	patch: (batchId: string, itemId: string, change: Partial<OutItem>) => void;
	/** Takes a delivered item away; the batch goes with its last one. */
	drop: (batchId: string, itemId: string) => void;
	setProgress: (itemId: string, percent: number) => void;
	pick: (channelId: string, files: File[], asDocument: boolean) => void;
	setPicked: (channelId: string, picked: Picked[]) => void;
}

let next = 0;
export const newId = () => `${Date.now().toString(36)}-${(next++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const useOutbox = create<OutboxState>((set) => ({
	batches: [],
	progress: {},
	picked: {},
	add: (batch) => set((s) => ({ batches: [...s.batches, batch] })),
	patch: (batchId, itemId, change) =>
		set((s) => ({
			batches: s.batches.map((b) => (b.id === batchId ? { ...b, items: b.items.map((i) => (i.id === itemId ? { ...i, ...change } : i)) } : b)),
		})),
	drop: (batchId, itemId) =>
		set((s) => ({
			progress: Object.fromEntries(Object.entries(s.progress).filter(([id]) => id !== itemId)),
			batches: s.batches.flatMap((b) => {
				if (b.id !== batchId) return [b];
				const items = b.items.filter((i) => i.id !== itemId);
				return items.length ? [{ ...b, items }] : [];
			}),
		})),
	setProgress: (itemId, percent) => set((s) => ({ progress: { ...s.progress, [itemId]: percent } })),
	pick: (channelId, files, asDocument) =>
		set((s) =>
			files.length
				? { picked: { ...s.picked, [channelId]: [...(s.picked[channelId] ?? []), ...files.map((file) => ({ id: newId(), file, asDocument }))] } }
				: s,
		),
	setPicked: (channelId, picked) =>
		set((s) => {
			const all = { ...s.picked };
			if (picked.length) all[channelId] = picked;
			else delete all[channelId];
			return { picked: all };
		}),
}));
