import { create } from 'zustand';

/**
 * A request from the moderation queue to show a reported message: the chat is opened and ChatArea scrolls to it.
 * `n` makes the same message jumpable twice. A link to a message uses it too, with its own words for a message that is
 * not there any more (`gone`).
 */
interface ReportJumpStore {
	request: { channelId: string; messageId: string; n: number; gone?: string } | null;
	jump: (channelId: string, messageId: string, gone?: string) => void;
	clear: () => void;
}

export const useReportJump = create<ReportJumpStore>((set, get) => ({
	request: null,
	jump: (channelId, messageId, gone) => set({ request: { channelId, messageId, gone, n: (get().request?.n ?? 0) + 1 } }),
	clear: () => set({ request: null }),
}));
