import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ install: vi.fn() }));
vi.mock('react-i18next', async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../api/bots.api', async (original) => ({ ...(await original<object>()), apiInstallBot: h.install }));
vi.mock('../hooks/use-administered-groups', () => ({ useAdministeredGroups: () => [{ id: 'c1', name: 'Team', members: [] }] }));
vi.mock('@/components/Avatar', () => ({ ChannelAvatar: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { initialScopes } from '../types/bots.types';
import { AddBotToChatDialog } from './add-bot-to-chat-dialog';

const show = (app?: { name: string; host: string; scopes: string[] }) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<AddBotToChatDialog bot={{ id: 'b', username: 'boards', app }} onClose={() => {}} />
		</QueryClientProvider>,
	);

describe('adding a bot to a chat', () => {
	beforeEach(() => h.install.mockReset().mockResolvedValue({}));

	it('starts from what the app was approved for', () => {
		expect(initialScopes({ name: 'x', host: 'x', scopes: ['members.read', 'messages.read', 'unknown'] })).toEqual(['messages.read', 'members.read']);
		expect(initialScopes(undefined)).toEqual(['messages.send']);
	});

	it('shows a connected app’s permissions, pre-selected and editable, before adding', async () => {
		show({ name: 'Boards', host: 'boards.example.com', scopes: ['messages.send', 'members.read'] });
		fireEvent.click(screen.getByText('Team'));
		expect(h.install).not.toHaveBeenCalled();
		const boxes = screen.getAllByRole('checkbox');
		expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false', 'true']);
		fireEvent.click(boxes[2]);
		fireEvent.click(screen.getByRole('button', { name: 'bots.channel.submit' }));
		await waitFor(() => expect(h.install).toHaveBeenCalledWith('c1', 'b', ['messages.send']));
	});

	it('adds another bot at once, for sending only', async () => {
		show();
		fireEvent.click(screen.getByText('Team'));
		await waitFor(() => expect(h.install).toHaveBeenCalledWith('c1', 'b', ['messages.send']));
	});
});
