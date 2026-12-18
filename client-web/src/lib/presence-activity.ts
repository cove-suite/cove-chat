/** How long a tab without any user input stays online before becoming idle. */
export const AUTO_IDLE_AFTER_MS = 5 * 60_000;

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

export interface PresenceActivityTracker {
	/** Starts listening for input. Reports the initial state. */
	start(): void;
	stop(): void;
	/** Forces a report of the current state, even if it was already reported (e.g. after the socket reconnects). */
	sync(): void;
	/** Whether the tab has seen user input within the idle timeout. */
	isActive(): boolean;
}

/**
 * Tracks whether the user has been active in this tab. Only five minutes without input count as idle; switching
 * tabs, minimising the window, or losing focus alone does not. Browser pages cannot reliably tell a locked device
 * from a tab switch, so lock detection is intentionally left out rather than idling on every hidden tab.
 */
export function createPresenceActivityTracker(
	onChange: (active: boolean) => void,
	idleAfterMs = AUTO_IDLE_AFTER_MS,
): PresenceActivityTracker {
	let started = false;
	let lastActivity = 0;
	let lastReported: boolean | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;

	const isActive = () => Date.now() - lastActivity < idleAfterMs;

	const clearTimer = () => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	};

	const emit = (force = false) => {
		const active = isActive();
		if (force || active !== lastReported) {
			lastReported = active;
			onChange(active);
		}
	};

	// Arms one timer for the next time the current activity would expire. It is not reset on every pointer move:
	// when it fires while activity has happened since, it simply schedules the next check.
	const schedule = () => {
		if (!started || timer !== null) return;
		const remaining = Math.max(0, idleAfterMs - (Date.now() - lastActivity));
		timer = setTimeout(() => {
			timer = null;
			emit();
			if (isActive()) schedule();
		}, remaining);
	};

	const onActivity = () => {
		lastActivity = Date.now();
		emit();
		schedule();
	};

	// Returning to the tab counts as activity, but leaving it does not count as idling.
	const onVisibilityChange = () => {
		if (document.visibilityState === 'visible') onActivity();
	};

	const start = () => {
		if (started) return;
		started = true;
		lastActivity = Date.now();
		lastReported = null;
		for (const event of ACTIVITY_EVENTS) {
			window.addEventListener(event, onActivity, { passive: true, capture: true });
		}
		window.addEventListener('focus', onActivity);
		document.addEventListener('visibilitychange', onVisibilityChange);
		emit();
		schedule();
	};

	const stop = () => {
		if (!started) return;
		started = false;
		clearTimer();
		for (const event of ACTIVITY_EVENTS) {
			window.removeEventListener(event, onActivity, { capture: true });
		}
		window.removeEventListener('focus', onActivity);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		lastReported = null;
	};

	const sync = () => {
		if (!started) return;
		emit(true);
		if (isActive()) schedule();
	};

	return { start, stop, sync, isActive };
}
