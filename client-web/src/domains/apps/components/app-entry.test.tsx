import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

import type { MarketplaceItem } from '@/domains/admin/types/marketplace.types';
import { useAuthStore } from '@/store/store';
import type { AuthUser } from '@/types/api';
import AppEntryDialog from './app-entry-dialog';

const item: MarketplaceItem = {
	id: 'org.example.board',
	name: 'Boards',
	username: 'boards',
	short: 'Task news',
	long: 'Posts task news to your chats.',
	author: 'x',
	version: '1.0.0',
	category: 'productivity',
	avatar_url: '',
	kind: 'app',
	connect_path: '/cove/connect',
	compatible: true,
	config: [],
	commands: [],
	installs: [],
};
const as = (server_role: string) => useAuthStore.setState({ user: { id: 'u', username: 'u', server_role } as AuthUser });
const open = vi.fn();
const onClose = vi.fn();

describe('AppEntryDialog', () => {
	beforeEach(() => {
		open.mockReset();
		onClose.mockReset();
		as('admin');
	});

	it('takes the address and opens the app, told which server asks', () => {
		render(<AppEntryDialog item={item} onClose={onClose} open={open} />);
		const field = screen.getByLabelText('Address of your Boards server');
		fireEvent.change(field, { target: { value: 'boards.example.com/x' } });
		fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
		expect(screen.getByRole('alert')).toHaveTextContent('without a path');
		expect(open).not.toHaveBeenCalled();
		fireEvent.change(field, { target: { value: 'boards.example.com' } });
		expect(screen.queryByRole('alert')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
		expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/boards\.example\.com\/cove\/connect\?server=http%3A%2F%2F/));
		expect(onClose).toHaveBeenCalled();
		expect(screen.queryByRole('button', { name: /Install/ })).toBeNull();
		expect(screen.queryByRole('switch')).toBeNull();
	});

	it('gives a moderator no Continue', () => {
		as('moderator');
		render(<AppEntryDialog item={item} onClose={onClose} open={open} />);
		expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
		expect(screen.getByLabelText('Address of your Boards server')).toBeDisabled();
	});
});
