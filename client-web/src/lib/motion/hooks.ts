import type { FeedItem } from '@/domains/messages/utils/feed-items';

/** Filled by the motion chunk once it has loaded, so that the first bundle only carries the calls. */
export const motionHooks: {
	feed?: (feed: HTMLElement | null, before: FeedItem[], after: FeedItem[]) => void;
	/** Goes up when the chat list changes because of something live: only then do its rows glide. */
	moved: number;
} = { moved: 0 };
