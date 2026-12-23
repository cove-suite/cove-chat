import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../hooks/use-chat-prefs-actions', () => ({
	useChatPrefsActions: () => ({ mute: vi.fn(), pin: vi.fn(), move: vi.fn(), archive: vi.fn() }),
}));
vi.mock('@/components/Avatar', () => ({
	Avatar: () => null,
	ChannelInitialsAvatar: () => null,
	SavedAvatar: () => null,
}));
vi.mock('@/domains/emoji/components/emoji', () => ({
	EmojiText: ({ text }: { text: string }) => <span>{text}</span>,
}));
vi.mock('@/domains/bots/components/verified-badge', () => ({ VerifiedBadge: () => null }));
vi.mock('@/domains/users/components/status-dot', () => ({ StatusDot: () => null }));
vi.mock('@/domains/federation/components/remote-badge', () => ({ RemoteBadge: () => null }));
vi.mock('@/api/client', () => ({ getFileUrl: (id: string) => `/files/${id}` }));

import { useWhisperStore } from '@/store/whisperStore';
import type { Channel } from '@/types/api';
import { ChannelRow } from './channel-row';

const dm = {
	id: 'dm-1',
	name: '',
	kind: 'dm',
	members: ['me', 'friend'],
	user_role: 0,
} as unknown as Channel;

function setup() {
	return render(
		<ChannelRow
			ch={dm}
			isGroup={false}
			user={{ id: 'me', username: 'me' } as never}
			isActive={false}
			onSelect={() => {}}
			onDeleteDM={() => {}}
			onViewProfile={() => {}}
		/>,
	);
}

describe('ChannelRow whisper indicator', () => {
	afterEach(() => {
		useWhisperStore.setState({ unreadCount: 0, activeSession: null });
	});

	it('marks the DM whose peer has unread Whisper messages', () => {
		useWhisperStore.setState({
			unreadCount: 2,
			activeSession: { peerId: 'friend' } as never,
		});
		setup();
		expect(screen.getByTestId('whisper-unread-indicator')).toBeInTheDocument();
	});

	it('does not mark other conversations', () => {
		useWhisperStore.setState({
			unreadCount: 1,
			activeSession: { peerId: 'someoneElse' } as never,
		});
		setup();
		expect(screen.queryByTestId('whisper-unread-indicator')).not.toBeInTheDocument();
	});
});
