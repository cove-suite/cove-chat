/**
 * Automatic idle handling for the web client's "Auto" online status.
 *
 * The server has no automatic idle state: "auto" simply stays online while connected. The web client therefore
 * manages it by switching an Auto user to the Idle ("away") preference while they are inactive and back to Auto
 * when they return. A marker remembers that we made the switch, so an explicit Away preference is never undone.
 */

export const AUTO_IDLE_MARKER_KEY = 'cove.autoIdleUser';

export interface AutoPresenceState {
	userId: string | null;
	/** Account status preference; empty is treated as Auto, like the rest of the client. */
	preference: string;
	/** True while the current Idle preference was set by automatic idling rather than chosen by the user. */
	autoIdle: boolean;
}

export interface AutoPresenceDeps {
	getState(): AutoPresenceState;
	setAutoIdle(value: boolean): void;
	updatePreference(preference: 'auto' | 'away'): Promise<void>;
	storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

export interface AutoPresenceController {
	/** Picks up a persisted auto-idle marker after a reload or on sign-in. */
	adopt(): void;
	/** Cancels automatic management (the user chose a status explicitly). */
	cancel(): void;
	/** Reconciles the account preference with the current activity. Calls are processed in order. */
	request(active: boolean): Promise<void>;
}

const isAuto = (preference: string) => preference === '' || preference === 'auto';

export function createAutoPresenceController(deps: AutoPresenceDeps): AutoPresenceController {
	const storage = deps.storage;

	const readMarker = (): string | null => {
		try {
			return storage?.getItem(AUTO_IDLE_MARKER_KEY) ?? null;
		} catch {
			return null;
		}
	};
	const writeMarker = (userId: string) => {
		try {
			storage?.setItem(AUTO_IDLE_MARKER_KEY, userId);
		} catch {
			/* storage unavailable: the in-memory flag still works for this page */
		}
	};
	const removeMarker = () => {
		try {
			storage?.removeItem(AUTO_IDLE_MARKER_KEY);
		} catch {
			/* storage unavailable */
		}
	};

	const reconcile = async (active: boolean) => {
		const { userId, preference, autoIdle } = deps.getState();
		if (!userId) return;

		if (active) {
			if (!autoIdle) {
				// A stale marker from a user who is no longer idled must not restore anything later.
				if (readMarker() === userId) removeMarker();
				return;
			}
			deps.setAutoIdle(false);
			removeMarker();
			// Only undo our own Away switch; if the preference was changed elsewhere, leave it alone.
			if (preference !== 'away') return;
			try {
				await deps.updatePreference('auto');
			} catch {
				const now = deps.getState();
				if (now.userId === userId && !now.autoIdle) {
					deps.setAutoIdle(true);
					writeMarker(userId);
				}
			}
			return;
		}

		if (autoIdle || !isAuto(preference)) return;
		deps.setAutoIdle(true);
		writeMarker(userId);
		try {
			await deps.updatePreference('away');
		} catch {
			const now = deps.getState();
			if (now.userId === userId && now.autoIdle && isAuto(now.preference)) {
				deps.setAutoIdle(false);
				removeMarker();
			}
		}
	};

	// Serialize changes so a quick idle -> active transition cannot be reordered by two in-flight PATCH requests.
	let queue: Promise<void> = Promise.resolve();
	let desired: boolean | null = null;

	const request = (active: boolean): Promise<void> => {
		desired = active;
		queue = queue.then(async () => {
			if (desired === null) return;
			const next = desired;
			desired = null;
			await reconcile(next);
		});
		return queue;
	};

	const adopt = () => {
		const { userId, preference, autoIdle } = deps.getState();
		if (!userId) return;
		const marker = readMarker();
		if (marker === userId && preference === 'away') {
			if (!autoIdle) deps.setAutoIdle(true);
			return;
		}
		if (marker && (marker !== userId || preference !== 'away')) removeMarker();
		if (autoIdle) deps.setAutoIdle(false);
	};

	const cancel = () => {
		removeMarker();
		if (deps.getState().autoIdle) deps.setAutoIdle(false);
	};

	return { adopt, cancel, request };
}
