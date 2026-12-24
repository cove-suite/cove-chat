import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const wsDeleteMessage = vi.hoisted(() => vi.fn());
vi.mock('@/ws', () => ({ wsDeleteMessage, wsEditMessage: vi.fn(), wsSetReaction: vi.fn() }));
vi.mock('react-i18next', async (load) => ({ ...(await load<typeof import('react-i18next')>()), useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
vi.mock('@/store/store', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: 'me', username: 'me' } }) }));
vi.mock('@/domains/albums/lazy', () => ({ Albums: ({ part }: { part: string }) => <div data-testid={`albums-${part}`} /> }));
vi.mock('./FileBubble', () => ({ FileBubble: () => <div data-testid="file-bubble" /> }));
vi.mock('./VideoMessageBubble', () => ({ VideoMessageBubble: () => null }));
vi.mock('../Avatar', () => ({ Avatar: () => null }));
vi.mock('@/domains/reminders/lazy', () => ({ Reminders: () => null }));
vi.mock('../UserProfileModal', () => ({ UserProfileModal: () => null }));
vi.mock('@/domains/reports/components/report-dialog', () => ({ ReportDialog: () => null }));
vi.mock('@/domains/messages/hooks/use-save-message', () => ({ useSaveMessage: () => ({ canSave: () => false, save: vi.fn() }) }));
vi.mock('@/domains/pins/hooks/use-pins', () => ({ usePinActions: () => ({ allowed: false, setPin: vi.fn() }), useIsPinned: () => false }));
vi.mock('../ConfirmModal', () => ({
	ConfirmModal: ({ isOpen, message, onConfirm }: { isOpen: boolean; message: string; onConfirm: () => void }) =>
		isOpen ? <button onClick={onConfirm}>{message}</button> : null,
}));

import type { Channel, Message } from '@/types/api';
import { MessageItem } from './MessageItem';

const channel = { id: 'c1', name: 'general', members: ['me', 'u2'], member_names: { me: 'me' } } as unknown as Channel;
const part = (pos: number) =>
	({
		id: `m${pos}`,
		channel_id: 'c1',
		sender_id: 'me',
		type: 'file',
		ciphertext: '',
		nonce: '',
		sent_at: '2026-01-01T10:00:00Z',
		group_id: 'group-12345',
		group_pos: pos,
		group_size: 2,
		text: JSON.stringify({ file_id: `f${pos}`, mime: 'image/png' }),
	}) as Message & { text?: string };

const show = (props: Partial<Parameters<typeof MessageItem>[0]>) => {
	const onForward = vi.fn();
	const onReply = vi.fn();
	const view = render(
		<QueryClientProvider client={new QueryClient()}>
			<MessageItem msg={part(0)} channel={channel} grouped={false} formatTime={() => '10:00'} onForward={onForward} onReply={onReply} {...props} />
		</QueryClientProvider>,
	);
	return { ...view, onForward, onReply };
};
const menu = (name: string) => {
	fireEvent.contextMenu(screen.getByTestId('albums-body'));
	fireEvent.click(screen.getByRole('menuitem', { name }));
};

describe('a message of several files', () => {
	it('is one bubble whose actions mean the first file', () => {
		const { onForward, onReply } = show({ parts: [part(0), part(1)] });
		expect(screen.queryByTestId('file-bubble')).not.toBeInTheDocument();
		menu('chat.action_reply');
		expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 'm0' }));
		menu('chat.menu.forward');
		expect(onForward).toHaveBeenCalledWith(expect.objectContaining({ id: 'm0' }));
	});

	it('asks once and removes all of them', () => {
		show({ parts: [part(0), part(1)] });
		menu('chat.action_delete');
		fireEvent.click(screen.getByRole('button', { name: 'albums.delete_all' }));
		expect(wsDeleteMessage).toHaveBeenCalledExactlyOnceWith('c1', 'm0', true);
	});

	it('looks like a normal message when only one is left', () => {
		show({});
		expect(screen.getByTestId('file-bubble')).toBeInTheDocument();
	});
});
