import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k) }),
}));
vi.mock('../strings/register', () => ({}));
vi.mock('@/lib/page-activity', () => ({ useVisibleInterval: () => undefined }));
vi.mock('../hooks/use-safety', () => ({
	useSafetyContacts: () => ({ data: [{ user_id: 'a', username: 'mina', status: 'accepted' }, { user_id: 'b', username: 'ali', status: 'waiting' }] }),
}));
const api = vi.hoisted(() => ({ apiSosSafe: vi.fn(), apiSosCancel: vi.fn(), apiExtendSos: vi.fn(), apiSosPosition: vi.fn(), apiStartSos: vi.fn(), apiGetActiveSos: vi.fn() }));
vi.mock('../api/sos.api', () => api);

import { resetActiveSos, setActiveSos, useActiveSos } from '../store/active-sos';
import { SosActiveBar } from './sos-active-bar';

const alert = (o: Record<string, unknown> = {}) =>
	({
		id: 's1',
		user_id: 'me',
		status: 'active',
		started_at: new Date(Date.now() - 8 * 60_000).toISOString(),
		expires_at: new Date(Date.now() + 52 * 60_000).toISOString(),
		on_my_way: [],
		...o,
	}) as never;

beforeEach(() => {
	Object.values(api).forEach((f) => f.mockReset());
	Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition: () => 1, clearWatch: () => undefined } });
});
afterEach(() => resetActiveSos());

describe('SosActiveBar', () => {
	it('draws nothing while no SOS is running', () => {
		render(<SosActiveBar />);
		expect(screen.queryByTestId('sos-active-bar')).toBeNull();
	});

	it('shows who it is shared with (only people who agreed) and the time left', () => {
		setActiveSos(alert());
		render(<SosActiveBar />);
		const bar = screen.getByTestId('sos-active-bar');
		expect(bar.textContent).toContain('sos.bar.title');
		expect(bar.textContent).toContain('"names":"mina"');
		expect(bar.textContent).not.toContain('ali');
		expect(bar.textContent).toContain('"minutes":"52"');
	});

	it('has one row of three buttons: only I\'m safe is filled', () => {
		setActiveSos(alert());
		render(<SosActiveBar />);
		const row = screen.getByTestId('sos-bar-actions');
		expect(Array.from(row.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['sos.bar.safe', 'sos.bar.add_hour_short', 'sos.bar.mistake']);
		expect(screen.getByTestId('sos-bar-safe').className).toContain('bg-background');
		expect(screen.getByTestId('sos-bar-add-hour').className).toContain('bg-transparent');
		expect(screen.getByTestId('sos-bar-mistake').className).toContain('bg-transparent');
		expect(screen.getByTestId('sos-bar-title').textContent).toContain('"minutes":"52"');
	});

	it('says so when the location is not being shared', () => {
		setActiveSos(alert());
		act(() => useActiveSos.setState({ noLocation: true }));
		render(<SosActiveBar />);
		expect(screen.getByTestId('sos-active-bar').textContent).toContain('sos.bar.no_location');
	});

	it("I'm safe ends it and the bar goes away", async () => {
		setActiveSos(alert());
		api.apiSosSafe.mockResolvedValueOnce(alert({ status: 'safe' }));
		render(<SosActiveBar />);
		fireEvent.click(screen.getByRole('button', { name: 'sos.bar.safe' }));
		await waitFor(() => expect(screen.queryByTestId('sos-active-bar')).toBeNull());
		expect(api.apiSosSafe).toHaveBeenCalledWith('s1');
	});

	it('Sent by mistake cancels it', async () => {
		setActiveSos(alert());
		api.apiSosCancel.mockResolvedValueOnce(alert({ status: 'cancelled' }));
		render(<SosActiveBar />);
		fireEvent.click(screen.getByRole('button', { name: 'sos.bar.mistake' }));
		await waitFor(() => expect(api.apiSosCancel).toHaveBeenCalledWith('s1'));
	});

	it('Add 1 hour extends, and is not offered once 8 hours are used', async () => {
		setActiveSos(alert());
		api.apiExtendSos.mockResolvedValueOnce(alert({ expires_at: new Date(Date.now() + 112 * 60_000).toISOString() }));
		const { unmount } = render(<SosActiveBar />);
		fireEvent.click(screen.getByRole('button', { name: 'sos.bar.add_hour_short' }));
		await waitFor(() => expect(api.apiExtendSos).toHaveBeenCalledWith('s1'));
		unmount();
		resetActiveSos();
		setActiveSos(alert({ started_at: new Date(Date.now() - 60_000).toISOString(), expires_at: new Date(Date.now() + 8 * 3_600_000 - 60_000).toISOString() }));
		render(<SosActiveBar />);
		expect(screen.queryByRole('button', { name: 'sos.bar.add_hour_short' })).toBeNull();
	});
});
