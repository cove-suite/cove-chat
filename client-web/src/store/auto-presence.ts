import { createAutoPresenceController } from '@/domains/users/utils/auto-presence';
import { createPresenceActivityTracker, type PresenceActivityTracker } from '@/lib/presence-activity';
import { onWS } from '@/ws';

import { useAuthStore } from './auth.slice';

function browserStorage(): Storage | undefined {
	try {
		return typeof window !== 'undefined' ? window.localStorage : undefined;
	} catch {
		return undefined;
	}
}

const controller = createAutoPresenceController({
	getState: () => {
		const { user, autoIdle } = useAuthStore.getState();
		return {
			userId: user?.id ?? null,
			preference: user?.status_preference ?? '',
			autoIdle,
		};
	},
	setAutoIdle: (autoIdle) => useAuthStore.getState().setAutoIdle(autoIdle),
	updatePreference: (status_preference) => useAuthStore.getState().updateUser({ status_preference }),
	storage: browserStorage(),
});

let started = false;
let tracker: PresenceActivityTracker | null = null;

/**
 * Installs automatic idle handling for the web client once. The tracker reports active <-> idle transitions, and the
 * controller switches an Auto account between the Auto and Idle ("away") preferences through the existing profile
 * endpoint. Runs for the whole app so signing in and out keeps the marker in sync.
 */
export function startAutoPresence(): void {
	if (started || typeof window === 'undefined') return;
	started = true;

	useAuthStore.subscribe((state, prev) => {
		if (!state.user) {
			// Keep the marker: signing out while auto-idled must still restore Auto on the next sign-in.
			if (state.autoIdle) useAuthStore.getState().setAutoIdle(false);
			return;
		}
		if (!prev.user || prev.user.id !== state.user.id) {
			controller.adopt();
			tracker?.sync();
		}
	});

	onWS('open', () => tracker?.sync());

	controller.adopt();
	tracker = createPresenceActivityTracker((active) => {
		void controller.request(active);
	});
	tracker.start();
}

/** The user picked a status themselves: stop managing Auto until they choose Auto again. */
export function cancelAutoIdle(): void {
	controller.cancel();
}
