import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChannelStore } from '@/store/store';
import { motionHooks } from './hooks';
import { noteEvent, onMutations, startMotion } from './watch';

const animated: Element[] = [];

let clock = 0;

beforeEach(() => {
	animated.length = 0;
	// Each test starts long after the last one's events.
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime((clock += 60_000));
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	Element.prototype.animate = function (this: Element) {
		animated.push(this);
		return { cancel: () => {}, finished: new Promise<void>(() => {}) } as unknown as Animation;
	} as typeof Element.prototype.animate;
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(Element.prototype, 'animate');
	document.body.innerHTML = '';
});

/** The records a change leaves behind, as the watcher's observer would get them. */
function recordsOf(change: () => void): MutationRecord[] {
	const observer = new MutationObserver(() => {});
	observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributeFilter: ['data-mine'], attributeOldValue: true });
	change();
	const records = observer.takeRecords();
	observer.disconnect();
	return records;
}

const badge = '<span data-testid="unread-badge">2</span>';
const chip = '<button data-mine="true"><img><span data-count>1</span></button>';

describe('onMutations', () => {
	it('keeps still for rows that mount with their badge and reactions', () => {
		onMutations(recordsOf(() => (document.body.innerHTML = `<div>${badge}<div data-reactions>${chip}</div></div>`)));
		expect(animated).toHaveLength(0);
	});

	it('bumps an unread number that appears on a row, and one that goes up', () => {
		document.body.innerHTML = '<div id="row"></div>';
		noteEvent('message', { id: 'x' });
		onMutations(recordsOf(() => (document.getElementById('row')!.innerHTML = badge)));
		const el = document.querySelector('[data-testid="unread-badge"]')!;
		onMutations(recordsOf(() => (el.firstChild!.nodeValue = '3')));
		expect(animated).toEqual([el, el]);
	});

	it('pops the emoji of my new reaction, and nothing when I take one back', () => {
		document.body.innerHTML = '<div id="row" data-msg-id="m1"></div>';
		noteEvent('reaction_update', { message_id: 'm1' });
		onMutations(recordsOf(() => (document.getElementById('row')!.innerHTML = `<div data-reactions>${chip}</div>`)));
		expect(animated).toEqual([document.querySelector('img')]);
		animated.length = 0;
		onMutations(recordsOf(() => document.querySelector('[data-mine]')!.setAttribute('data-mine', 'false')));
		expect(animated).toHaveLength(0);
	});

	it('keeps still for numbers and reactions that a refetch or the kept copy filled in', () => {
		document.body.innerHTML = `<div id="row" data-msg-id="m2">${badge}</div>`;
		const el = document.querySelector('[data-testid="unread-badge"]')!;
		onMutations(recordsOf(() => (el.firstChild!.nodeValue = '9')));
		onMutations(recordsOf(() => document.getElementById('row')!.insertAdjacentHTML('beforeend', `<div data-reactions>${chip}</div>`)));
		// An event long ago no longer counts.
		noteEvent('reaction_update', { message_id: 'm2' });
		noteEvent('message', { id: 'y' });
		vi.setSystemTime((clock += 10_000));
		onMutations(recordsOf(() => (el.firstChild!.nodeValue = '10')));
		onMutations(recordsOf(() => document.querySelector('[data-reactions]')!.insertAdjacentHTML('beforeend', chip)));
		expect(animated).toHaveLength(0);
	});

	it('slides in a reply started in an open composer, not one the composer mounts with', () => {
		document.body.innerHTML = '';
		onMutations(recordsOf(() => (document.body.innerHTML = '<div id="bar"><div data-reply></div></div>')));
		expect(animated).toHaveLength(0);
		const bar = document.getElementById('bar')!;
		bar.innerHTML = '';
		onMutations(recordsOf(() => (bar.innerHTML = '<div data-reply></div>')));
		expect(animated).toEqual([bar.firstElementChild]);
	});
});

describe('the chat list', () => {
	const change = () => useChannelStore.setState({ channels: [] });

	it('lets its rows glide after a live event or a picked menu item, not after a refetch or a reconnect', () => {
		const stop = startMotion();
		const before = motionHooks.moved;
		change();
		expect(motionHooks.moved).toBe(before);
		noteEvent('message', { id: 'z' });
		change();
		expect(motionHooks.moved).toBe(before + 1);
		vi.setSystemTime((clock += 10_000));
		change();
		expect(motionHooks.moved).toBe(before + 1);
		document.body.innerHTML = '<div role="menuitem">Pin</div>';
		(document.body.firstElementChild as HTMLElement).click();
		change();
		expect(motionHooks.moved).toBe(before + 2);
		stop();
	});
});
