import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const cardUser = vi.fn();
vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('@/domains/messages/components/bubble-context', () => ({ useBubble: () => ({ time: <span>10:30</span> }), useClaimBubble: () => undefined }));
vi.mock('@/components/Avatar', () => ({ Avatar: () => <span data-testid="avatar" /> }));
vi.mock('@/components/UserProfileModal', () => ({ UserProfileModal: () => null }));
vi.mock('@/domains/channels/hooks/use-open-direct-message', () => ({ useOpenDirectMessage: () => async () => undefined }));
vi.mock('../hooks/use-card-user', () => ({ useCardUser: (id: string) => cardUser(id) }));
vi.mock('@/store/store', () => ({
	useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me', domain: 'cove.example.org' }, relationships: [], incomingRequests: [], relationshipAction: async () => undefined }),
}));

import { ContactMessage } from './contact-message';

const card = (o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, user_id: 'u1', username: 'deniz', domain: 'cove.example.org', ...o });
const msg = (text: string, extra: Record<string, unknown> = {}) => ({ id: 'm1', channel_id: 'c1', sender_id: 'me', type: 'contact', text, ...extra }) as never;
const ready = { state: 'ready', username: 'deniz', domain: 'cove.example.org', avatarId: undefined, remote: false, isBot: false };

describe('ContactMessage', () => {
	it("shows phone and email as links on the sender's own card (the server's self flag), with no copy buttons", () => {
		cardUser.mockReturnValue(ready);
		render(<ContactMessage msg={msg(card({ user_id: 'me', phone: '+905320000000', email: 'd@example.org' }), { self: true })} channel={{} as never} />);
		expect(screen.getByRole('link', { name: '+905320000000' }).getAttribute('href')).toBe('tel:+905320000000');
		expect(screen.getByRole('link', { name: 'd@example.org' }).getAttribute('href')).toBe('mailto:d@example.org');
		expect(screen.queryByRole('button', { name: 'contacts.copy_phone' })).toBeNull();
		expect(screen.getByText('contacts.your_card')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('puts the time on the name row and never shows this server or a contact icon', () => {
		cardUser.mockReturnValue(ready);
		render(<ContactMessage msg={msg(card())} channel={{} as never} />);
		expect(screen.getByText('10:30')).toBeTruthy();
		expect(screen.queryByText('cove.example.org')).toBeNull();
		expect(screen.queryByText('localhost')).toBeNull();
	});

	it('uses a received card\'s phone as the muted line and does not repeat it', () => {
		cardUser.mockReturnValue({ ...ready, username: 'ali' });
		render(<ContactMessage msg={msg(card({ user_id: 'u2', username: 'ali', phone: '+905320000000' }), { sender_id: 'u2', self: true })} channel={{} as never} />);
		expect(screen.getAllByText('+905320000000')).toHaveLength(1);
	});

	it("never shows details on a card the server did not mark as the sender's own, whatever the body says", () => {
		cardUser.mockReturnValue(ready);
		render(<ContactMessage msg={msg(card({ phone: '+905320000000', email: 'd@example.org' }))} channel={{} as never} />);
		expect(screen.queryByText('+905320000000')).toBeNull();
		expect(screen.queryByText('d@example.org')).toBeNull();
	});

	it("offers Message and Add friend on someone else's card", () => {
		cardUser.mockReturnValue({ ...ready, username: 'ali' });
		render(<ContactMessage msg={msg(card({ user_id: 'u2', username: 'ali' }), { sender_id: 'other' })} channel={{} as never} />);
		expect(screen.getByRole('button', { name: 'contacts.card_message' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'contacts.card_add_friend' })).toBeTruthy();
	});

	it('shows the server name alone under an account of another server and offers View profile', () => {
		cardUser.mockReturnValue({ ...ready, username: 'jonas', domain: 'talk.example.org', remote: true });
		render(<ContactMessage msg={msg(card({ user_id: 'u3', username: 'jonas', domain: 'talk.example.org' }), { sender_id: 'other' })} channel={{} as never} />);
		expect(screen.getByText('talk.example.org')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'contacts.card_view_profile' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'contacts.card_add_friend' })).toBeNull();
	});

	it('a deleted account reads "Deleted account" and has no actions or lines', () => {
		cardUser.mockReturnValue({ state: 'deleted' });
		render(<ContactMessage msg={msg(card({ user_id: 'u4' }), { sender_id: 'other' })} channel={{} as never} />);
		expect(screen.getByText('contacts.deleted')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('a body that is not a card shows a plain line', () => {
		cardUser.mockReturnValue({ state: 'loading' });
		render(<ContactMessage msg={msg('nonsense')} channel={{} as never} />);
		expect(screen.getByText('contacts.invalid')).toBeTruthy();
	});
});
