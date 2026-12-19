import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'en' } }),
}));
vi.mock('../strings/register', () => ({}));
vi.mock('@/domains/location/components/tile-map', () => ({ TileMap: (p: { grey?: boolean }) => <div data-testid="map" data-grey={String(!!p.grey)} /> }));
vi.mock('@/domains/location/components/open-in-maps', () => ({ OpenInMaps: () => <button type="button">open-in-maps</button> }));
vi.mock('@/domains/location/hooks/use-maps-info', () => ({ useMapsInfo: () => ({ mapsEnabled: true, attribution: 'osm' }) }));
vi.mock('@/domains/channels/hooks/use-open-direct-message', () => ({ useOpenDirectMessage: () => async () => undefined }));
vi.mock('@/lib/page-activity', () => ({ useVisibleInterval: () => undefined }));
vi.mock('@/store/store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me' } }) }));
const lookup = vi.hoisted(() => ({ names: {} as Record<string, string> }));
vi.mock('../hooks/use-user-names', () => ({
	useUserNames: (ids: string[], known: Record<string, string> = {}) => Object.fromEntries(ids.flatMap((id) => (known[id] || lookup.names[id] ? [[id, known[id] || lookup.names[id]]] : []))),
}));
vi.mock('../api/sos.api', () => ({ apiOnMyWay: vi.fn() }));
vi.mock('./sos-request-card', () => ({ SosRequestCard: () => <div data-testid="request-card" /> }));

import { SosMessage } from './sos-message';

const channel = { id: 'c1', members: ['me', 'deniz'], member_names: { me: 'mina', deniz: 'deniz', ali: 'ali' } } as never;
const hour = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const state = (o: Record<string, unknown> = {}) => ({
	id: 's1',
	user_id: 'deniz',
	status: 'active',
	started_at: new Date(Date.now() - 60_000).toISOString(),
	expires_at: hour(1),
	lat: 41,
	lng: 29,
	acc: 14,
	updated_at: new Date(Date.now() - 20_000).toISOString(),
	on_my_way: [],
	...o,
});
const body = (o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, note: 'I need help.', started_at: new Date().toISOString(), ...o });
const msg = (st: unknown, text = body(), sender = 'deniz') => ({ id: 'm1', channel_id: 'c1', sender_id: sender, type: 'sos', text, sos_state: st }) as never;

describe('SosMessage', () => {
	it('an active SOS shows the warning, the note, the map and the receiver actions', () => {
		render(<SosMessage msg={msg(state())} channel={channel} />);
		const card = screen.getByTestId('sos-card');
		expect(card.getAttribute('data-status')).toBe('active');
		expect(screen.getByText(/sos.card.needs_help/)).toBeTruthy();
		expect(screen.getByText('I need help.')).toBeTruthy();
		expect(screen.getByTestId('map').getAttribute('data-grey')).toBe('false');
		expect(screen.getByRole('button', { name: /sos.card.on_my_way/ })).toBeTruthy();
		expect(screen.getByRole('button', { name: /sos.card.message/ })).toBeTruthy();
		expect(screen.getByText('open-in-maps')).toBeTruthy();
	});

	it('Call and the number appear only when the sender shared a phone', () => {
		const { unmount } = render(<SosMessage msg={msg(state())} channel={channel} />);
		expect(screen.queryByText(/sos.card.call/)).toBeNull();
		unmount();
		render(<SosMessage msg={msg(state(), body({ phone: '+90 532 000 00 00' }))} channel={channel} />);
		expect(screen.getByRole('link', { name: /sos.card.call/ }).getAttribute('href')).toBe('tel:+905320000000');
		expect(screen.getByText('+90 532 000 00 00')).toBeTruthy();
	});

	it('shows who is on the way, and disables the button once I am', () => {
		render(<SosMessage msg={msg(state({ on_my_way: ['ali', 'me'] }))} channel={channel} />);
		expect(screen.getByTestId('sos-coming').textContent).toContain('sos.card.are_coming');
		const btn = screen.getByRole('button', { name: /sos.card.you_coming/ }) as HTMLButtonElement;
		expect(btn.disabled).toBe(true);
	});

	it('names people who are not in this chat from the profile lookup, never "Someone" for a known id', () => {
		lookup.names = { zed: 'zed' };
		render(<SosMessage msg={msg(state({ on_my_way: ['zed'] }))} channel={channel} />);
		expect(screen.getByTestId('sos-coming').textContent).toContain('"names":"zed"');
		expect(screen.getByTestId('sos-coming').textContent).not.toContain('chat.someone');
		lookup.names = {};
	});

	it('falls back to "someone" only while the name is unknown', () => {
		render(<SosMessage msg={msg(state({ on_my_way: ['zed'] }))} channel={channel} />);
		expect(screen.getByTestId('sos-coming').textContent).toContain('chat.someone');
	});

	it('says "You are on the way" when only I am coming', () => {
		render(<SosMessage msg={msg(state({ on_my_way: ['me'] }))} channel={channel} />);
		expect(screen.getByTestId('sos-coming').textContent).toBe('sos.card.you_on_way');
	});

	it('with three or more it says the first name and how many others', () => {
		render(<SosMessage msg={msg(state({ on_my_way: ['ali', 'me', 'deniz2', 'x'] }))} channel={channel} />);
		const text = screen.getByTestId('sos-coming').textContent ?? '';
		expect(text).toContain('sos.card.coming_others');
		expect(text).toContain('"name":"sos.card.you"');
		expect(text).toContain('"count":3');
	});

	it('safe turns calm: grey map, no actions, no note', () => {
		render(<SosMessage msg={msg(state({ status: 'safe', ended_at: new Date().toISOString() }))} channel={channel} />);
		expect(screen.getByTestId('sos-card').getAttribute('data-status')).toBe('safe');
		expect(screen.getByText(/sos.card.is_safe/)).toBeTruthy();
		expect(screen.getByTestId('map').getAttribute('data-grey')).toBe('true');
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.queryByText('I need help.')).toBeNull();
	});

	it('cancelled says it was a mistake and shows no location', () => {
		render(<SosMessage msg={msg(state({ status: 'cancelled', lat: undefined, lng: undefined }))} channel={channel} />);
		expect(screen.getByText(/sos.card.cancelled/)).toBeTruthy();
		expect(screen.getByText(/sos.card.by_mistake/)).toBeTruthy();
		expect(screen.queryByTestId('map')).toBeNull();
		expect(screen.getByText('sos.card.no_location_shared')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('an active SOS past its expiry reads as ended even before the server says so', () => {
		render(<SosMessage msg={msg(state({ expires_at: new Date(Date.now() - 1000).toISOString() }))} channel={channel} />);
		expect(screen.getByTestId('sos-card').getAttribute('data-status')).toBe('ended');
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('the sender sees their own SOS without receiver actions', () => {
		render(<SosMessage msg={msg(state({ user_id: 'me' }), body(), 'me')} channel={channel} />);
		expect(screen.getByText('sos.card.your_active')).toBeTruthy();
		expect(screen.queryByRole('button', { name: /sos.card.on_my_way/ })).toBeNull();
	});

	it('an SOS with no position says so instead of drawing a map', () => {
		render(<SosMessage msg={msg(state({ lat: undefined, lng: undefined }))} channel={channel} />);
		expect(screen.queryByTestId('map')).toBeNull();
		expect(screen.getByText('sos.card.no_location')).toBeTruthy();
	});

	it('a contact request is its own card, and a message without a state shows a plain line', () => {
		const { unmount } = render(<SosMessage msg={msg({ kind: 'contact_request', user_id: 'deniz', status: 'waiting', started_at: 'x', on_my_way: [] })} channel={channel} />);
		expect(screen.getByTestId('request-card')).toBeTruthy();
		unmount();
		render(<SosMessage msg={msg(undefined)} channel={channel} />);
		expect(screen.getByText('sos.card.invalid')).toBeTruthy();
	});
});
