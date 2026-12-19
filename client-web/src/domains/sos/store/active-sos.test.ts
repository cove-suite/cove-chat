import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
	apiStartSos: vi.fn(),
	apiGetActiveSos: vi.fn(),
	apiSosPosition: vi.fn(),
	apiSosSafe: vi.fn(),
	apiSosCancel: vi.fn(),
	apiExtendSos: vi.fn(),
}));
vi.mock('../api/sos.api', () => api);

import { launchSos, markSafe, refreshActiveSos, resetActiveSos, setActiveSos, useActiveSos } from './active-sos';
import type { SosAlertState } from '../utils/sos-core';

const future = () => new Date(Date.now() + 3_600_000).toISOString();
const alert = (o: Partial<SosAlertState> = {}): SosAlertState => ({
	id: 's1',
	user_id: 'me',
	status: 'active',
	started_at: new Date().toISOString(),
	expires_at: future(),
	on_my_way: [],
	...o,
});

const watch = vi.fn(() => 7);
const clearWatch = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	Object.values(api).forEach((f) => f.mockReset());
	watch.mockClear();
	clearWatch.mockClear();
	Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition: watch, clearWatch, getCurrentPosition: vi.fn() } });
});
afterEach(() => {
	resetActiveSos();
	vi.useRealTimers();
});

describe('active SOS state', () => {
	it('an active state shows the bar and starts the position watch once', () => {
		setActiveSos(alert());
		setActiveSos(alert({ on_my_way: ['u2'] }));
		expect(useActiveSos.getState().sos?.on_my_way).toEqual(['u2']);
		expect(watch).toHaveBeenCalledTimes(1);
	});

	it('safe, cancelled and ended all take the bar away and stop the watch', () => {
		for (const status of ['safe', 'cancelled', 'ended'] as const) {
			setActiveSos(alert());
			setActiveSos(alert({ status }));
			expect(useActiveSos.getState().sos).toBeNull();
		}
		expect(clearWatch).toHaveBeenCalled();
	});

	it('an end of some other SOS does not touch the running one', () => {
		setActiveSos(alert());
		setActiveSos(alert({ id: 'other', status: 'safe' }));
		expect(useActiveSos.getState().sos?.id).toBe('s1');
	});

	it('a state past its expiry is not shown as active', () => {
		setActiveSos(alert({ expires_at: new Date(Date.now() - 1000).toISOString() }));
		expect(useActiveSos.getState().sos).toBeNull();
	});

	it('restores a running SOS from the server, and clears it when the server has none', async () => {
		api.apiGetActiveSos.mockResolvedValueOnce(alert());
		await refreshActiveSos();
		expect(useActiveSos.getState().sos?.id).toBe('s1');
		api.apiGetActiveSos.mockResolvedValueOnce(null);
		await refreshActiveSos();
		expect(useActiveSos.getState().sos).toBeNull();
	});

	it('a failed restore keeps what is shown', async () => {
		setActiveSos(alert());
		api.apiGetActiveSos.mockRejectedValueOnce(new Error('offline'));
		await refreshActiveSos();
		expect(useActiveSos.getState().sos?.id).toBe('s1');
	});

	it('"I\'m safe" ends it through the API', async () => {
		setActiveSos(alert());
		api.apiSosSafe.mockResolvedValueOnce(alert({ status: 'safe' }));
		await markSafe();
		expect(api.apiSosSafe).toHaveBeenCalledWith('s1');
		expect(useActiveSos.getState().sos).toBeNull();
	});
});

describe('sending', () => {
	it('with a position the first update goes out at once', async () => {
		api.apiStartSos.mockResolvedValueOnce({ sos_state: alert() });
		api.apiSosPosition.mockResolvedValue({ sos_state: alert(), accepted: true });
		const r = await launchSos('help', { lat: 41, lng: 29, acc: 12 });
		expect(r.located).toBe(true);
		expect(api.apiStartSos).toHaveBeenCalledWith('help');
		await vi.advanceTimersByTimeAsync(10);
		expect(api.apiSosPosition).toHaveBeenCalledWith('s1', 41, 29, 12);
		expect(useActiveSos.getState().noLocation).toBe(false);
	});

	it('without a position (refused) the SOS still goes out and says so', async () => {
		api.apiStartSos.mockResolvedValueOnce({ sos_state: alert() });
		const r = await launchSos('  ', null);
		expect(r.located).toBe(false);
		expect(api.apiStartSos).toHaveBeenCalledWith(undefined);
		expect(useActiveSos.getState().noLocation).toBe(true);
		expect(api.apiSosPosition).not.toHaveBeenCalled();
	});
});
