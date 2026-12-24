import type { FeedItem } from '@/domains/messages/utils/feed-items';
import { animate } from './animate';
import { MOTION } from './values';

type MessageRow = Extract<FeedItem, { type: 'msg' }>;

/** A message counts as live for this long after the socket delivered it; a later refetch must not replay it. */
const LIVE_MS = 3000;
/** Rows above the new one that move up with it; the rest are far out of view. */
const MOVED_ROWS = 30;
const AT_BOTTOM = 100;

const arrived = new Map<string, number>();
let sentAt = 0;
let openedAt = 0;

/** Another chat is shown: only what arrives from now on may move in it. */
export function noteOpened(): void {
	openedAt = Date.now();
}

export function noteArrival(id: string): void {
	const now = Date.now();
	for (const [key, at] of arrived) if (now - at > LIVE_MS) arrived.delete(key);
	arrived.set(id, now);
}

const messages = (items: FeedItem[]) => items.filter((i): i is MessageRow => i.type === 'msg');

export function popIn(el: Element, ms: number = 220): void {
	animate(el, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], ms, MOTION.pop);
}

/**
 * Called after the feed's rows changed and before they are painted. Only a message that was just sent or has just
 * arrived at the bottom moves: opening a chat, older pages, a refetch and reading further up stay still.
 */
export function animateFeed(feed: HTMLElement | null, before: FeedItem[], after: FeedItem[]): void {
	if (!feed || before === after || document.hidden) return;
	const had = messages(before);
	const known = new Set(had.map((i) => i.id));
	const now = messages(after);
	const kept = new Set(now.map((i) => i.id));
	// A "sending" placeholder left: what comes next is the server's copy of it.
	if (had.some((i) => i.msg.pending === 'sending' && !kept.has(i.id))) sentAt = Date.now();

	// A chat known to be empty (its introduction is already shown), as opposed to one still loading.
	const empty = had.length === 0 && before.some((i) => i.type === 'header');
	const firstKnown = now.findIndex((i) => known.has(i.id));
	// Otherwise nothing in common means another chat, or the first page.
	if (!empty && firstKnown < 0) return;
	const added = empty || firstKnown > 0 ? now[0] : null;
	if (!added || Math.abs(feed.scrollTop) >= AT_BOTTOM) return;
	// Files being sent: their tiles fly in from the send window, so only the rest of the chat moves here.
	const files = added.msg.id.startsWith('out-');
	// The server's copy of a file sent on its own takes the place of its row.
	if (!files && had.some((i) => i.msg.id.startsWith('out-') && !kept.has(i.id))) return;
	const pending = added.msg.pending === 'sending';
	const at = arrived.get(added.msg.id);
	if (!files && !pending && (at === undefined || Date.now() - at > LIVE_MS || (empty && at < openedAt))) return;
	arrived.delete(added.msg.id);

	const row = feed.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(added.msg.id)}"]`);
	if (!row) return;
	// The server's copy of a message that already came in as "sending": only its tick changes.
	const ticks = row.querySelector('[data-testid="seen-ticks"]');
	if (!pending && ticks && Date.now() - sentAt < LIVE_MS) {
		sentAt = 0;
		popIn(ticks);
		return;
	}
	const height = row.offsetHeight;
	const own = !!row.querySelector('[data-bubble="own"]');
	const side = own !== (getComputedStyle(row).direction === 'rtl') ? 'right' : 'left';
	const transformOrigin = `bottom ${side}`;
	if (files) animate(row, [{ opacity: 0 }, { opacity: 1 }], MOTION.medium);
	else animate(row, [{ opacity: 0, transform: 'translateY(44px) scale(.96)', transformOrigin }, { opacity: 1, transform: 'none', transformOrigin }]);
	let above = row.nextElementSibling;
	for (let i = 0; above && i < MOVED_ROWS; i++, above = above.nextElementSibling) {
		animate(above, [{ transform: `translateY(${height}px)` }, { transform: 'none' }], files ? 380 : undefined);
	}
}
