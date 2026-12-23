import { create } from 'zustand';

/** Where the quick reaction bar is open. There is one slot, so only one message can show the bar at a time. */
export interface QuickBar {
	messageId: string;
	/** Viewport point of the click that opened it. */
	x: number;
	y: number;
	/** The clicked message row: "more" opens its menu. */
	row: HTMLElement;
	/** The message feed: the bar stays inside it and closes when it scrolls. */
	feed: HTMLElement | null;
}

interface QuickBarState {
	bar: QuickBar | null;
	open: (bar: QuickBar) => void;
	/** Closes the bar; with a message id, only when the bar belongs to that message. */
	close: (messageId?: string) => void;
}

export const useQuickBarStore = create<QuickBarState>((set) => ({
	bar: null,
	open: (bar) => set({ bar }),
	close: (messageId) => set((s) => (!s.bar || (messageId && s.bar.messageId !== messageId) ? s : { bar: null })),
}));
