import { describe, expect, it, vi } from 'vitest';

import {
	AUTO_IDLE_MARKER_KEY,
	createAutoPresenceController,
	type AutoPresenceState,
} from './auto-presence';

function memoryStorage(initial: Record<string, string> = {}) {
	const items = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key),
		has: (key: string) => items.has(key),
	};
}

function setup(initial: Partial<AutoPresenceState> = {}, marker?: string) {
	const state: AutoPresenceState = {
		userId: 'u1',
		preference: 'auto',
		autoIdle: false,
		...initial,
	};
	const storage = memoryStorage(marker ? { [AUTO_IDLE_MARKER_KEY]: marker } : {});
	const updatePreference = vi.fn(async (preference: 'auto' | 'away') => {
		state.preference = preference;
	});
	const controller = createAutoPresenceController({
		getState: () => state,
		setAutoIdle: (autoIdle) => {
			state.autoIdle = autoIdle;
		},
		updatePreference,
		storage,
	});
	return { state, storage, updatePreference, controller };
}

describe('auto presence controller', () => {
	it('switches Auto to Idle when idle and back to Auto when active', async () => {
		const { state, storage, updatePreference, controller } = setup();

		await controller.request(false);
		expect(updatePreference).toHaveBeenLastCalledWith('away');
		expect(state.preference).toBe('away');
		expect(state.autoIdle).toBe(true);
		expect(storage.getItem(AUTO_IDLE_MARKER_KEY)).toBe('u1');

		await controller.request(true);
		expect(updatePreference).toHaveBeenLastCalledWith('auto');
		expect(state.preference).toBe('auto');
		expect(state.autoIdle).toBe(false);
		expect(storage.getItem(AUTO_IDLE_MARKER_KEY)).toBeNull();
	});

	it('leaves explicit status preferences alone', async () => {
		const { updatePreference, controller } = setup({ preference: 'dnd' });

		await controller.request(false);
		await controller.request(true);

		expect(updatePreference).not.toHaveBeenCalled();
	});

	it('does not undo an explicit Away status that was not set by auto-idling', async () => {
		const { state, updatePreference, controller } = setup({ preference: 'away' });

		await controller.request(false);
		await controller.request(true);

		expect(updatePreference).not.toHaveBeenCalled();
		expect(state.preference).toBe('away');
	});

	it('restores Auto after a reload while auto-idled', async () => {
		const { state, controller } = setup({ preference: 'away', autoIdle: false }, 'u1');

		controller.adopt();
		expect(state.autoIdle).toBe(true);

		await controller.request(true);
		expect(state.preference).toBe('auto');
		expect(state.autoIdle).toBe(false);
	});

	it('drops a marker belonging to a different account', () => {
		const { state, storage, controller } = setup({ userId: 'u2', preference: 'away' }, 'u1');

		controller.adopt();

		expect(state.autoIdle).toBe(false);
		expect(storage.has(AUTO_IDLE_MARKER_KEY)).toBe(false);
	});

	it('cancel stops auto-idling when the user picks a status', async () => {
		const { state, storage, updatePreference, controller } = setup();
		await controller.request(false);
		updatePreference.mockClear();

		controller.cancel();

		expect(state.autoIdle).toBe(false);
		expect(storage.has(AUTO_IDLE_MARKER_KEY)).toBe(false);
		await controller.request(true);
		expect(updatePreference).not.toHaveBeenCalled();
	});

	it('coalesces a quick idle then active transition before any request is sent', async () => {
		const { state, updatePreference, controller } = setup();

		const idle = controller.request(false);
		const active = controller.request(true);
		await Promise.all([idle, active]);

		expect(updatePreference).not.toHaveBeenCalled();
		expect(state.preference).toBe('auto');
	});

	it('waits for an in-flight idle request before restoring Auto', async () => {
		const state: AutoPresenceState = { userId: 'u1', preference: 'auto', autoIdle: false };
		let release!: () => void;
		const calls: string[] = [];
		const updatePreference = vi.fn(async (preference: 'auto' | 'away') => {
			calls.push(preference);
			if (preference === 'away') {
				await new Promise<void>((resolve) => {
					release = resolve;
				});
			}
			state.preference = preference;
		});
		const controller = createAutoPresenceController({
			getState: () => state,
			setAutoIdle: (autoIdle) => {
				state.autoIdle = autoIdle;
			},
			updatePreference,
		});

		const idle = controller.request(false);
		while (!release) await Promise.resolve();
		const active = controller.request(true);
		expect(calls).toEqual(['away']);
		release();
		await Promise.all([idle, active]);

		expect(calls).toEqual(['away', 'auto']);
		expect(state.preference).toBe('auto');
		expect(state.autoIdle).toBe(false);
	});

	it('rolls back the marker if switching to Idle fails, so a later sync can retry', async () => {
		const { state, storage, updatePreference, controller } = setup();
		updatePreference.mockRejectedValueOnce(new Error('offline'));

		await controller.request(false);

		expect(state.autoIdle).toBe(false);
		expect(storage.has(AUTO_IDLE_MARKER_KEY)).toBe(false);
	});
});
