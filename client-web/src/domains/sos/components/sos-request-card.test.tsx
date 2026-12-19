import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('../strings/register', () => ({}));
vi.mock('@/store/store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me' } }) }));
const accept = vi.fn(async () => ({}));
const decline = vi.fn(async () => undefined);
vi.mock('../hooks/use-safety', () => ({ useSafetyActions: () => ({ accept: { mutateAsync: accept }, decline: { mutateAsync: decline } }) }));

import { SosRequestCard } from './sos-request-card';

const channel = { id: 'c1', members: ['me', 'deniz'], member_names: { me: 'mina', deniz: 'deniz' } } as never;
const req = (status: string, asker = 'deniz') =>
	({ id: 'm1', channel_id: 'c1', sender_id: asker, type: 'sos', sos_state: { kind: 'contact_request', user_id: asker, status, started_at: 'x', on_my_way: [] } }) as never;
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

beforeEach(() => {
	accept.mockClear();
	decline.mockClear();
});

describe('SosRequestCard', () => {
	it('a waiting request asked of me has Agree and Not now', async () => {
		wrap(<SosRequestCard msg={req('waiting')} channel={channel} />);
		fireEvent.click(screen.getByRole('button', { name: 'sos.request.accept' }));
		await waitFor(() => expect(accept).toHaveBeenCalledWith('deniz'));
		fireEvent.click(screen.getByRole('button', { name: 'sos.request.decline' }));
		await waitFor(() => expect(decline).toHaveBeenCalledWith('deniz'));
	});

	it('an answered request has no buttons', () => {
		wrap(<SosRequestCard msg={req('accepted')} channel={channel} />);
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.getByTestId('sos-request').getAttribute('data-status')).toBe('accepted');
	});

	it('my own request has no buttons while waiting', () => {
		wrap(<SosRequestCard msg={req('waiting', 'me')} channel={channel} />);
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.getByText('sos.request.waiting_mine')).toBeTruthy();
	});
});
