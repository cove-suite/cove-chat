import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendLocationMessage = vi.fn(async () => true);
vi.mock('@/domains/location/utils/send-location', () => ({ sendLocationMessage: (...a: unknown[]) => (sendLocationMessage as any)(...a) }));
const sendContactMessage = vi.fn(async () => true);
vi.mock('@/domains/contacts/utils/send-contact', () => ({ sendContactMessage: (...a: unknown[]) => (sendContactMessage as any)(...a) }));
vi.mock('@/domains/contacts/hooks/use-contact-details', () => ({
	useContactDetails: () => ({ data: { phone: '+905320000000', email: 'd@example.org' }, isLoading: false }),
}));
vi.mock('@/components/Avatar', () => ({ Avatar: () => <span /> }));
vi.mock('@/store/store', () => ({
	useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me', username: 'deniz', domain: 'cove.example.org' } }),
}));
vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string, o?: { bot?: string }) => (o?.bot ? `${k}:${o.bot}` : k) }),
}));
vi.mock('@/components/modal-shell', () => ({
	ModalShell: ({ open, title, children, footer }: any) => (open ? <div role="dialog" aria-label={title}>{children}{footer}</div> : null),
}));

import { BotButtonGrid } from '../components/bot-button-grid';
import { parseBotMessage } from '../utils/bot-message';
import { useButtonRequest } from './use-button-request';

function Harness() {
	const r = useButtonRequest('chan1', 'parcelbot');
	return (
		<>
			<BotButtonGrid rows={[[{ label: 'Share where I am', request: 'location' }]]} onPress={() => undefined} onRequest={r.onRequest} />
			{r.dialog}
		</>
	);
}

describe('location request buttons', () => {
	beforeEach(() => {
		sendLocationMessage.mockClear();
		(globalThis.navigator as any).geolocation = {
			getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude: 41.01, longitude: 28.97, accuracy: 12 } }),
		};
	});

	it('shares nothing until the person confirms', async () => {
		render(<Harness />);
		expect(screen.queryByRole('dialog')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Share where I am' }));
		const dialog = await screen.findByRole('dialog');
		expect(dialog.getAttribute('aria-label')).toBe('location.consent_title:parcelbot');
		expect(sendLocationMessage).not.toHaveBeenCalled();
	});

	it('Cancel sends nothing and closes the dialog', async () => {
		render(<Harness />);
		fireEvent.click(screen.getByRole('button', { name: 'Share where I am' }));
		fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(sendLocationMessage).not.toHaveBeenCalled();
	});

	it('confirming sends a normal, plain location message into the chat', async () => {
		render(<Harness />);
		fireEvent.click(screen.getByRole('button', { name: 'Share where I am' }));
		fireEvent.click(await screen.findByRole('button', { name: 'location.consent_send' }));
		await waitFor(() => expect(sendLocationMessage).toHaveBeenCalledTimes(1));
		expect(sendLocationMessage).toHaveBeenCalledWith('chan1', { lat: 41.01, lng: 28.97, acc: 12 });
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	it('a request button is disabled where nothing handles requests', () => {
		render(<BotButtonGrid rows={[[{ label: 'Share where I am', request: 'location' }]]} onPress={() => undefined} />);
		expect((screen.getByRole('button', { name: 'Share where I am' }) as HTMLButtonElement).disabled).toBe(true);
	});
});

function ContactHarness() {
	const r = useButtonRequest('chan1', 'parcelbot');
	return (
		<>
			<BotButtonGrid rows={[[{ label: 'Share my contact', request: 'contact' }]]} onPress={() => undefined} onRequest={r.onRequest} />
			{r.dialog}
		</>
	);
}

describe('contact request buttons', () => {
	beforeEach(() => sendContactMessage.mockClear());

	it('shares nothing until the person confirms, and lists a box per saved field, both off', async () => {
		render(<ContactHarness />);
		fireEvent.click(screen.getByRole('button', { name: 'Share my contact' }));
		const dialog = await screen.findByRole('dialog');
		expect(dialog.getAttribute('aria-label')).toBe('contacts.consent_title:parcelbot');
		expect(screen.getByRole('checkbox', { name: 'contacts.phone' }).getAttribute('aria-checked')).toBe('false');
		expect(screen.getByRole('checkbox', { name: 'contacts.email' }).getAttribute('aria-checked')).toBe('false');
		expect(sendContactMessage).not.toHaveBeenCalled();
	});

	it('Cancel sends nothing and closes the dialog', async () => {
		render(<ContactHarness />);
		fireEvent.click(screen.getByRole('button', { name: 'Share my contact' }));
		fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(sendContactMessage).not.toHaveBeenCalled();
	});

	it('Share with nothing ticked sends the account alone', async () => {
		render(<ContactHarness />);
		fireEvent.click(screen.getByRole('button', { name: 'Share my contact' }));
		fireEvent.click(await screen.findByRole('button', { name: 'contacts.consent_send' }));
		await waitFor(() => expect(sendContactMessage).toHaveBeenCalledTimes(1));
		expect(sendContactMessage).toHaveBeenCalledWith(
			'chan1',
			{ id: 'me', username: 'deniz', domain: 'cove.example.org' },
			{ own: true, details: { phone: '+905320000000', email: 'd@example.org' }, chosen: { phone: false, email: false } },
		);
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	it('Share sends exactly the ticked fields', async () => {
		render(<ContactHarness />);
		fireEvent.click(screen.getByRole('button', { name: 'Share my contact' }));
		fireEvent.click(await screen.findByRole('checkbox', { name: 'contacts.phone' }));
		fireEvent.click(screen.getByRole('button', { name: 'contacts.consent_send' }));
		await waitFor(() => expect(sendContactMessage).toHaveBeenCalledTimes(1));
		expect((sendContactMessage.mock.calls[0] as unknown[])[2]).toMatchObject({ chosen: { phone: true, email: false } });
	});
});

describe('bot message parsing of request buttons', () => {
	const parse = (buttons: unknown) => parseBotMessage(JSON.stringify({ v: 1, text: 'hi', buttons }));
	it('keeps a location request button', () => {
		expect(parse([[{ label: 'Where', request: 'location' }]])?.buttons?.[0][0]).toMatchObject({ label: 'Where', request: 'location' });
	});
	it('keeps a contact request button', () => {
		expect(parse([[{ label: 'Share', request: 'contact' }]])?.buttons?.[0][0]).toMatchObject({ label: 'Share', request: 'contact' });
	});
	it('drops a request that this client does not know, and a button that mixes a request with a callback or link', () => {
		expect(parse([[{ label: 'Hi', request: 'teleport' }]])?.buttons).toEqual([]);
		expect(parse([[{ label: 'Hi', request: 'location', custom_id: 'x' }]])?.buttons).toEqual([]);
		expect(parse([[{ label: 'Hi', request: 'location', url: 'https://example.com' }]])?.buttons).toEqual([]);
	});
});
