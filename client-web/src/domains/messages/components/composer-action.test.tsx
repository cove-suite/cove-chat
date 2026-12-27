import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rel = vi.fn();
const start = vi.fn();
const error = vi.fn();
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('sonner', () => ({ toast: { error: (m: string) => error(m) } }));
vi.mock('@/store/store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel({ relationshipAction: rel }) }));
vi.mock('@/domains/bots/utils/start-bot-chat', () => ({ startBotChat: (b: unknown) => start(b) }));
vi.mock('@/components/Chat/DeleteChatModal', () => ({ DeleteChatModal: () => <div>delete dialog</div> }));

import { ComposerAction } from './composer-action';

const channel = { id: 'dm1', name: '', members: ['me', 'x'], member_names: { x: 'dicebot' } } as never;
const press = () => fireEvent.click(screen.getByTestId('composer-action'));

describe('ComposerAction', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		rel.mockResolvedValue({});
		start.mockResolvedValue('dm1');
	});

	it('unblocks a person without starting anything', async () => {
		render(<ComposerAction reason="blocked" channel={channel} peerId="x" />);
		press();
		await waitFor(() => expect(rel).toHaveBeenCalledWith('x', 'unblock'));
		expect(start).not.toHaveBeenCalled();
	});

	it('unblocks a bot and starts it again', async () => {
		render(<ComposerAction reason="blockedBot" channel={channel} peerId="x" />);
		press();
		await waitFor(() => expect(start).toHaveBeenCalledWith({ id: 'x', username: 'dicebot' }));
		expect(rel).toHaveBeenCalledWith('x', 'unblock');
	});

	it('does not start a bot that could not be unblocked, and says so', async () => {
		rel.mockRejectedValue(new Error('nope'));
		render(<ComposerAction reason="blockedBot" channel={channel} peerId="x" />);
		press();
		await waitFor(() => expect(error).toHaveBeenCalledWith('nope'));
		expect(start).not.toHaveBeenCalled();
	});

	it('asks before deleting the chat of a deleted account', () => {
		render(<ComposerAction reason="deleted" channel={channel} peerId="x" />);
		press();
		expect(screen.getByText('delete dialog')).toBeTruthy();
		expect(rel).not.toHaveBeenCalled();
	});
});
