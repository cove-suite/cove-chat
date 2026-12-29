import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../hooks/use-bots', () => {
	const idle = () => ({ isPending: false, mutateAsync: vi.fn() });
	return { useDeleteBot: idle, useRotateBotToken: idle, useSetBotVerified: idle, useUpdateBot: idle };
});

import { useAuthStore } from '@/store/store';
import type { AuthUser } from '@/types/api';
import type { Bot } from '../types/bots.types';
import { ManageBotDialog } from './manage-bot-dialog';

const bot: Bot = {
	id: 'b',
	username: 'boards',
	owner_id: 'u',
	public: false,
	disabled: false,
	online: false,
	install_count: 0,
	created_at: '',
	webhook_url: 'https://boards.example.com/w',
	app: { name: 'Boards', host: 'boards.example.com', scopes: [] },
};
const show = (server_role: string, over: Partial<Bot> = {}) => {
	useAuthStore.setState({ user: { id: 'u', username: 'u', server_role } as AuthUser });
	render(<ManageBotDialog bot={{ ...bot, ...over }} onClose={() => {}} onSecret={() => {}} />);
};
const secrets = () => [screen.queryByText('bots.manage.webhook'), screen.queryByText('bots.manage.rotate_token'), screen.queryByText('bots.manage.rotate_webhook')];

describe('ManageBotDialog of a connected app', () => {
	it('offers an owner who is no admin only what is not refused', () => {
		show('');
		expect(secrets()).toEqual([null, null, null]);
		expect(screen.getByText('bots.manage.enabled')).toBeInTheDocument();
		expect(screen.getByText('bots.manage.delete')).toBeInTheDocument();
	});

	it('offers an admin everything', () => {
		show('admin');
		for (const found of secrets()) expect(found).not.toBeNull();
	});

	it('leaves another bot as it was', () => {
		show('', { app: undefined });
		for (const found of secrets()) expect(found).not.toBeNull();
	});
});
