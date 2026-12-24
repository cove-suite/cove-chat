import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '@/domains/messages/utils/feed-items';
import { afterExit, animate } from './animate';
import { animateFeed, noteArrival, noteOpened } from './feed';

const animations: { el: Element; frames: Keyframe[]; cancel: ReturnType<typeof vi.fn> }[] = [];
let calm = false;

beforeEach(() => {
	animations.length = 0;
	calm = false;
	vi.useFakeTimers();
	vi.stubGlobal('matchMedia', () => ({ matches: calm }));
	vi.stubGlobal('CSS', { escape: (s: string) => s });
	// jsdom has no Web Animations: this one records the call and never reports the end, like a background tab.
	Element.prototype.animate = function (this: Element, frames: Keyframe[]) {
		const animation = { el: this, frames, cancel: vi.fn(), finished: new Promise<void>(() => {}) };
		animations.push(animation);
		return animation as unknown as Animation;
	} as typeof Element.prototype.animate;
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(Element.prototype, 'animate');
	document.body.innerHTML = '';
});

const move = [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }];

describe('animate', () => {
	it('cuts short what is still running on the element', () => {
		const el = document.createElement('div');
		animate(el, move);
		animate(el, move);
		expect(animations[0].cancel).toHaveBeenCalled();
		expect(animations[1].cancel).not.toHaveBeenCalled();
	});

	it('only fades with reduced motion, and does nothing for pure movement', () => {
		calm = true;
		const el = document.createElement('div');
		animate(el, move);
		expect(animations[0].frames.every((f) => !('transform' in f))).toBe(true);
		expect(animate(el, [{ transform: 'scale(.5)' }, { transform: 'none' }])).toBeNull();
	});

	it('removes a leaving element once, even when the animation never ends', () => {
		const el = document.createElement('div');
		document.body.append(el);
		const done = vi.fn(() => el.remove());
		const finish = afterExit(el, move, 200, done);
		expect(el.isConnected).toBe(true);
		vi.advanceTimersByTime(300);
		finish();
		expect(el.isConnected).toBe(false);
		expect(done).toHaveBeenCalledTimes(1);
	});

	it('removes it where there are no animations at all', () => {
		Reflect.deleteProperty(Element.prototype, 'animate');
		const done = vi.fn();
		afterExit(document.createElement('div'), move, 200, done);
		vi.advanceTimersByTime(0);
		expect(done).toHaveBeenCalled();
	});
});

const item = (id: string, pending?: 'sending') => ({ type: 'msg', id, grouped: false, last: true, msg: { id, pending } }) as unknown as FeedItem;

function feedWith(...ids: string[]) {
	const feed = document.createElement('div');
	feed.innerHTML = ids.map((id) => `<div data-msg-id="${id}"></div>`).join('');
	document.body.append(feed);
	return feed;
}

describe('animateFeed', () => {
	it('keeps still when a chat opens or another one is shown', () => {
		const feed = feedWith('a', 'b');
		noteArrival('a');
		animateFeed(feed, [], [item('a'), item('b')]);
		animateFeed(feed, [item('x')], [item('a'), item('b')]);
		expect(animations).toHaveLength(0);
	});

	it('keeps still when older messages load', () => {
		animateFeed(feedWith('a', 'b', 'c'), [item('a')], [item('a'), item('b'), item('c')]);
		expect(animations).toHaveLength(0);
	});

	it('keeps still for messages a refetch brought, and while older messages are read', () => {
		animateFeed(feedWith('b', 'a'), [item('a')], [item('b'), item('a')]);
		const feed = feedWith('c', 'b');
		Object.defineProperty(feed, 'scrollTop', { value: -500 });
		noteArrival('c');
		animateFeed(feed, [item('b')], [item('c'), item('b')]);
		expect(animations).toHaveLength(0);
	});

	it('raises a live message and moves the ones above with it, only for the newest', () => {
		const feed = feedWith('c', 'b', 'a');
		noteArrival('b');
		noteArrival('c');
		animateFeed(feed, [item('a')], [item('c'), item('b'), item('a')]);
		expect(animations.map((a) => a.el.getAttribute('data-msg-id'))).toEqual(['c', 'b', 'a']);
		expect(animations[0].frames[0].transform).toContain('translateY(44px)');
	});

	it('raises the first message of an empty chat, but not one that was there before the chat was opened', () => {
		const header = { type: 'header', id: 'welcome-header' } as FeedItem;
		noteArrival('old');
		vi.advanceTimersByTime(10);
		noteOpened();
		animateFeed(feedWith('old'), [header], [item('old'), header]);
		expect(animations).toHaveLength(0);
		noteArrival('new');
		animateFeed(feedWith('new'), [header], [item('new'), header]);
		expect(animations.map((a) => a.el.getAttribute('data-msg-id'))).toEqual(['new']);
		animations.length = 0;
		animateFeed(feedWith('mine'), [header], [item('mine', 'sending'), header]);
		expect(animations).toHaveLength(1);
	});

	it('raises a message being sent, and only pops the tick when the server copy replaces it', () => {
		const feed = feedWith('local', 'a');
		animateFeed(feed, [item('a')], [item('local', 'sending'), item('a')]);
		expect(animations).toHaveLength(2);
		animations.length = 0;
		animateFeed(feed, [item('local', 'sending'), item('a')], [item('a')]);
		feed.innerHTML = '<div data-msg-id="real"><span data-testid="seen-ticks"></span></div><div data-msg-id="a"></div>';
		noteArrival('real');
		animateFeed(feed, [item('a')], [item('real'), item('a')]);
		expect(animations.map((a) => a.el.getAttribute('data-testid'))).toEqual(['seen-ticks']);
	});
});
