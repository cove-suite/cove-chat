import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/domains/system/hooks/use-server-feature', () => ({ useServerFeature: () => false }));
vi.mock('@/hooks/useVoiceChat', () => ({ useVoiceChat: () => ({ startVoice: vi.fn(), stopVoice: vi.fn(), callsBlocked: false }) }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
vi.mock('../Avatar', () => ({ Avatar: () => null, ChannelInitialsAvatar: () => null, SavedAvatar: () => null }));
vi.mock('@/domains/emoji/components/emoji', () => ({ EmojiText: ({ text }: { text: string }) => <span>{text}</span> }));

import '@/i18n';
import type { Channel } from '@/types/api';
import { ChatTopbar } from './ChatTopbar';

const group = { id: 'c1', name: 'Tide Watchers', kind: 'group', members: ['me'], user_role: 0 } as unknown as Channel;
const topbar = (searchOpen: boolean) => (
	<ChatTopbar channel={group} currentUserId="me" searchOpen={searchOpen} onSearchOpenChange={() => {}} searchBar={<div data-testid="bar" />} />
);

describe('ChatTopbar with search', () => {
	it('gives the whole header to the search bar, hiding the title and buttons', () => {
		const { rerender } = render(topbar(false));
		expect(screen.queryByTestId('bar')).toBeNull();
		expect(screen.getByText('Tide Watchers').closest('.hidden')).toBeNull();

		rerender(topbar(true));
		expect(screen.getByTestId('bar').closest('.hidden')).toBeNull();
		expect(screen.getByText('Tide Watchers').closest('.hidden')).not.toBeNull();
		expect(screen.getByTitle('Start a call').closest('.hidden')).not.toBeNull();
		expect(screen.getByTestId('chat-search-open').closest('.hidden')).not.toBeNull();
	});
});
