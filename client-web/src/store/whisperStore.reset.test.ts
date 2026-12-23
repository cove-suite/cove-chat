import { afterEach, expect, it, vi } from 'vitest';

import { useWhisperStore, type ActiveWhisperSession } from './whisperStore';

afterEach(() => vi.restoreAllMocks());

it('resetWhisper drops the session, its files, a pending invite and the unread notice', () => {
	const revoke = vi.fn();
	vi.stubGlobal('URL', Object.assign(URL, { revokeObjectURL: revoke }));
	useWhisperStore.setState({
		activeSession: {
			sessionId: 's1',
			peerId: 'peer',
			messages: [{ id: 'm1', text: 'secret', expiresAt: null, file: { name: 'a.png', blobUrl: 'blob:a' } }],
		} as unknown as ActiveWhisperSession,
		incomingInvite: { sessionId: 's2', initiatorId: 'x', initiatorUsername: 'x', pubKey: 'k', expiryMode: 'session_only' },
		isWhisperModeActive: true,
		whisperPeerId: 'peer',
		unreadCount: 3,
	});

	useWhisperStore.getState().resetWhisper();

	expect(useWhisperStore.getState()).toMatchObject({
		activeSession: null,
		incomingInvite: null,
		isWhisperModeActive: false,
		whisperPeerId: null,
		unreadCount: 0,
	});
	expect(revoke).toHaveBeenCalledWith('blob:a');
});
