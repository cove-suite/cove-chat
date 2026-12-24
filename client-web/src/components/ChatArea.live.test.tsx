import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import '@/i18n';
import type { Channel } from '@/types/api';
import ChatArea from './ChatArea';

const ws = vi.hoisted(() => new Map<string, (payload: unknown) => void>());
vi.mock('@/ws', async (original) => ({
	...(await original<typeof import('@/ws')>()),
	decryptMessage: vi.fn(async () => '{}'),
	wsSendReadReceipt: vi.fn(),
	onWS: (type: string, handler: (payload: unknown) => void) => {
		ws.set(type, handler);
		return () => {};
	},
}));
// The chunk that joins files sent together never arrives.
vi.mock('@/domains/albums/lazy', () => ({ albums: () => null, loadForList: () => new Promise<void>(() => {}), loadAlbums: () => new Promise(() => {}), useAlbums: () => undefined, Albums: () => null }));
vi.mock('@/lib/db', () => ({ db: { getCachedMessages: async () => [], cacheMessages: async () => {} } }));
vi.mock('@/hooks/useMessages', () => ({ useMessages: () => ({ data: undefined }) }));
vi.mock('@/domains/pins/hooks/use-pins', () => ({ usePins: () => ({ data: [] }) }));
vi.mock('@/domains/messages/hooks/use-audio-playlist', () => ({ useAudioPlaylist: () => {} }));
vi.mock('@/hooks/useChatSearch', () => ({ useChatSearch: () => ({ results: [], position: 0, active: false }) }));
vi.mock('@/domains/system/hooks/use-server-feature', () => ({ useServerFeature: () => false }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({ useServerCapabilities: () => ({ supports: () => false }) }));
vi.mock('./Chat/ChatTopbar', () => ({ ChatTopbar: () => null }));
vi.mock('./Chat/ChatMessageFeed', () => ({ ChatMessageFeed: () => null }));
vi.mock('./Chat/VoicePlayer', () => ({ VoicePlayer: () => null }));
vi.mock('./Chat/ForwardModal', () => ({ ForwardModal: () => null }));
vi.mock('./Chat/ChatBackgroundPattern', () => ({ ChatBackgroundPattern: () => null }));
vi.mock('./Chat/ChatSearchPanel', () => ({ ChatSearchPanel: () => null }));
vi.mock('./Chat/ChatSearchBar', () => ({ ChatSearchBar: () => null }));
vi.mock('./Chat/ChatSearchFilters', () => ({ ChatSearchFilters: () => null }));
vi.mock('./Voice/VoiceCallStage', () => ({ VoiceCallStage: () => null }));
vi.mock('@/domains/messages/components/chat-input-area', () => ({ ChatInputArea: () => null }));
vi.mock('@/domains/messages/components/next-mention-button', () => ({ NextMentionButton: () => null }));
vi.mock('@/domains/messages/components/emoji-dock', () => ({ EmojiDock: () => null }));
vi.mock('@/domains/pins/components/pinned-bar', () => ({ PinnedBar: () => null }));
vi.mock('@/domains/reminders/lazy', () => ({ Reminders: () => null }));
vi.mock('@/domains/whisper/components/whisper-chat-area', () => ({ WhisperChatArea: () => null }));

it('puts a file of a group in its place at once, without waiting for the albums chunk', async () => {
	const client = new QueryClient();
	render(
		<QueryClientProvider client={client}>
			<ChatArea channel={{ id: 'c1', name: 'g', members: [] } as unknown as Channel} />
		</QueryClientProvider>,
	);
	ws.get('message')!({ id: 'm1', channel_id: 'c1', sender_id: 'u2', type: 'file', group_id: 'group-123', sent_at: '2026-01-01T00:00:00Z' });
	await waitFor(() => expect(JSON.stringify(client.getQueryData(['messages', 'c1']) ?? null)).toContain('"m1"'));
});
