import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendLocationMessage = vi.fn(async () => true);
vi.mock('@/domains/location/utils/send-location', () => ({ sendLocationMessage: (...a: unknown[]) => (sendLocationMessage as any)(...a) }));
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

describe('bot message parsing of request buttons', () => {
	const parse = (buttons: unknown) => parseBotMessage(JSON.stringify({ v: 1, text: 'hi', buttons }));
	it('keeps a location request button', () => {
		expect(parse([[{ label: 'Where', request: 'location' }]])?.buttons?.[0][0]).toMatchObject({ label: 'Where', request: 'location' });
	});
	it('drops a request that this client does not know, and a button that mixes a request with a callback or link', () => {
		expect(parse([[{ label: 'Hi', request: 'contact' }]])?.buttons).toEqual([]);
		expect(parse([[{ label: 'Hi', request: 'location', custom_id: 'x' }]])?.buttons).toEqual([]);
		expect(parse([[{ label: 'Hi', request: 'location', url: 'https://example.com' }]])?.buttons).toEqual([]);
	});
});
