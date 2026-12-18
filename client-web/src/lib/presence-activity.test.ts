import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installPageActivity } from './page-activity';
import { createPresenceActivityTracker, type PresenceActivityTracker } from './presence-activity';

function setVisibility(state: 'visible' | 'hidden') {
	Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
	document.dispatchEvent(new Event('visibilitychange'));
}

describe('presence activity tracker', () => {
	let tracker: PresenceActivityTracker | null = null;

	beforeEach(() => {
		vi.useFakeTimers();
		installPageActivity();
		setVisibility('visible');
		window.dispatchEvent(new Event('focus'));
	});

	afterEach(() => {
		tracker?.stop();
		tracker = null;
		vi.useRealTimers();
	});

	it('starts active while visible and focused', () => {
		const onChange = vi.fn();
		tracker = createPresenceActivityTracker(onChange);
		tracker.start();

		expect(onChange).toHaveBeenLastCalledWith(true);
		expect(tracker.isActive()).toBe(true);
	});

	it('stays active when the tab is hidden or the window loses focus', () => {
		const onChange = vi.fn();
		tracker = createPresenceActivityTracker(onChange);
		tracker.start();

		setVisibility('hidden');
		window.dispatchEvent(new Event('blur'));
		expect(tracker.isActive()).toBe(true);
		expect(onChange).toHaveBeenLastCalledWith(true);

		setVisibility('visible');
		expect(tracker.isActive()).toBe(true);
	});

	it('goes idle after five minutes without input even while the tab stays visible and focused', () => {
		const onChange = vi.fn();
		tracker = createPresenceActivityTracker(onChange);
		tracker.start();

		vi.advanceTimersByTime(5 * 60_000 - 1);
		expect(tracker.isActive()).toBe(true);

		vi.advanceTimersByTime(1);
		expect(tracker.isActive()).toBe(false);
		expect(onChange).toHaveBeenLastCalledWith(false);
	});

	it('goes idle after the inactivity timeout and wakes on input', () => {
		const onChange = vi.fn();
		tracker = createPresenceActivityTracker(onChange, 1000);
		tracker.start();

		vi.advanceTimersByTime(999);
		expect(tracker.isActive()).toBe(true);

		vi.advanceTimersByTime(1);
		expect(tracker.isActive()).toBe(false);
		expect(onChange).toHaveBeenLastCalledWith(false);

		window.dispatchEvent(new Event('keydown'));
		expect(onChange).toHaveBeenLastCalledWith(true);
		expect(tracker.isActive()).toBe(true);
	});

	it('does not idle while input keeps arriving', () => {
		const onChange = vi.fn();
		tracker = createPresenceActivityTracker(onChange, 1000);
		tracker.start();

		vi.advanceTimersByTime(800);
		window.dispatchEvent(new Event('pointermove'));
		vi.advanceTimersByTime(800);
		expect(tracker.isActive()).toBe(true);

		vi.advanceTimersByTime(200);
		expect(tracker.isActive()).toBe(false);
	});

	it('sync reports the current state again for a fresh connection', () => {
		const onChange = vi.fn();
		tracker = createPresenceActivityTracker(onChange);
		tracker.start();
		onChange.mockClear();

		tracker.sync();

		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(true);
	});
});
