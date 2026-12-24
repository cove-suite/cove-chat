/**
 * Motion for things that change while they are on screen. It loads after the first paint and watches the page, so only
 * a change to something already there moves: whatever mounts together with its chat, list or screen stays still.
 */
import { useAppStore } from '@/store/store';
import { useFoldersStore } from '@/domains/folders/store/folders.store';
import { onWS } from '@/ws';
import { useChannelStore } from '@/store/store';
import type { Message } from '@/types/api';
import { animate, reducedMotion } from './animate';
import { animateFeed, noteArrival, noteOpened, popIn } from './feed';
import { motionHooks } from './hooks';
import { slideMarker } from './marker';
import { enterFromSide } from './side';
import { MOTION } from './values';

const BADGE = '[data-testid="unread-badge"]';
const CHIP = '[data-mine]';
/** How long after a live event the change it causes may still move. */
const LIVE_MS = 1500;

// Numbers, reactions, ticks and the list's order also change when a refetch, a reconnect or the on-device copy fills
// them in. Those stay still: each needs its own live event (or, for the list, a menu item the person picked).
const reacted = new Map<string, number>();
let messageAt = 0;
let readAt = 0;
let listAt = 0;

const fresh = (at: number | undefined) => at !== undefined && Date.now() - at < LIVE_MS;

export function noteEvent(type: 'message' | 'reaction_update' | 'read_update' | 'channel_prefs' | 'pick', payload?: unknown): void {
	const now = Date.now();
	if (type === 'reaction_update') reacted.set((payload as { message_id: string }).message_id, now);
	else if (type === 'read_update') readAt = now;
	else {
		listAt = now;
		if (type !== 'message') return;
		messageAt = now;
		noteArrival((payload as Message).id);
	}
}

/** The reaction change in this element is one that just came in. */
const liveReaction = (el: Element) => fresh(reacted.get(el.closest<HTMLElement>('[data-msg-id]')?.dataset.msgId ?? ''));

function bump(badge: Element): void {
	animate(badge, [{ transform: 'scale(.4)' }, { transform: 'scale(1.18)', offset: 0.6 }, { transform: 'none' }], 320, MOTION.out, 120);
}

/** My own reaction was just added: the emoji jumps. */
function popIcon(chip: Element): void {
	const icon = chip.firstElementChild;
	if (icon) animate(icon, [{ transform: 'none' }, { transform: 'scale(1.45) rotate(-8deg)', offset: 0.4 }, { transform: 'none' }], 420);
}

function added(node: Element, record: MutationRecord): void {
	if (node.matches(BADGE)) {
		if (fresh(messageAt)) bump(node);
	} else if (node.matches('[data-count]')) {
		if (!liveReaction(node)) return;
		const before = Number(record.removedNodes[0]?.textContent);
		const from = Number(node.textContent) >= before ? 14 : -14;
		if (before) animate(node, [{ opacity: 0, transform: `translateY(${from}px)` }, { opacity: 1, transform: 'none' }], MOTION.fast, MOTION.out, 90);
	} else if (node.matches(CHIP) || node.matches('[data-reactions]')) {
		if (!liveReaction(node)) return;
		const chips = node.matches(CHIP) ? [node] : Array.from(node.querySelectorAll(CHIP));
		for (const chip of chips) if (chip.getAttribute('data-mine') === 'true') popIcon(chip);
	} else if (node.matches('[data-reply]')) {
		// A reply the person just started: a composer that mounts with one brings it along without moving.
		animate(node, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }]);
	} else if (node.tagName === 'svg' && (record.target as Element).matches('[data-testid="seen-ticks"]') && fresh(readAt)) popIn(node);
}

const isOn = (el: Element) => el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'true';
const groupOf = (el: Element) => el.closest('[data-marker-group]') ?? el.parentElement;

export function onMutations(records: MutationRecord[]): void {
	if (document.hidden) return;
	const switched: HTMLElement[] = [];
	for (const record of records) {
		if (record.type === 'attributes') {
			const el = record.target as HTMLElement;
			if (record.attributeName === 'data-mine') {
				if (record.oldValue === 'false' && el.getAttribute('data-mine') === 'true' && liveReaction(el)) popIcon(el);
			} else if (el.getAttribute('role') === 'tab' || el.closest('[data-marker-group]')) switched.push(el);
			continue;
		}
		const parent = record.type === 'characterData' ? record.target.parentElement : (record.target as Element);
		if (parent?.matches?.(BADGE)) {
			if (fresh(messageAt)) bump(parent);
			continue;
		}
		for (const node of record.addedNodes) if (node instanceof Element) added(node, record);
	}
	for (const to of switched) {
		if (!isOn(to)) continue;
		const group = groupOf(to);
		const from = switched.find((el) => el !== to && !isOn(el) && groupOf(el) === group);
		if (from && group instanceof HTMLElement) slideMarker(group, from, to);
	}
}

const tabOrder = () => ['all', 'dms', 'channels', ...useFoldersStore.getState().folders.map((f) => `folder:${f.id}`)];

export function startMotion(): () => void {
	motionHooks.feed = animateFeed;
	const observer = new MutationObserver(onMutations);
	observer.observe(document.body, {
		subtree: true,
		childList: true,
		characterData: true,
		attributeFilter: ['aria-selected', 'aria-current', 'data-mine'],
		attributeOldValue: true,
	});
	const events = ['message', 'reaction_update', 'read_update', 'channel_prefs'] as const;
	const stops = events.map((type) => onWS(type, (payload) => noteEvent(type, payload)));
	// Pinning, moving and archiving are picked from a menu.
	const picked = (e: Event) => {
		if ((e.target as Element).closest?.('[role="menuitem"]')) noteEvent('pick');
	};
	document.addEventListener('click', picked, true);
	// Runs before React draws the change, so the rows read the new number in the same render.
	const stopList = useChannelStore.subscribe((state, previous) => {
		if (state.activeChannel?.id !== previous.activeChannel?.id) noteOpened();
		if (state.channels !== previous.channels && fresh(listAt) && !reducedMotion()) motionHooks.moved++;
	});
	const stopTabs = useAppStore.subscribe((state, previous) => {
		if (state.sidebarTab === previous.sidebarTab) return;
		const order = tabOrder();
		const step = order.indexOf(state.sidebarTab) - order.indexOf(previous.sidebarTab);
		// After the list shows the new tab.
		requestAnimationFrame(() => {
			const list = document.querySelector('[data-motion-list]');
			if (list) enterFromSide(list, step);
		});
	});
	return () => {
		observer.disconnect();
		stops.forEach((stop) => stop());
		document.removeEventListener('click', picked, true);
		stopList();
		stopTabs();
		motionHooks.feed = undefined;
	};
}
