import { expect, it, vi } from 'vitest';

import type { AuthUser, Channel } from '@/types/api';

vi.mock('@/lib/whisperCrypto', async (original) => ({
	...(await original<object>()),
	importPublicKey: vi.fn().mockResolvedValue({}),
	generateWhisperKeypair: vi.fn().mockResolvedValue({ publicKey: {}, privateKey: {} }),
	exportPublicKey: vi.fn().mockResolvedValue(new Uint8Array([1])),
	deriveWhisperSecrets: vi.fn().mockResolvedValue({ sessionKey: {}, safetyNumber: '1' }),
}));

import { useAuthStore } from './auth.slice';
import { useChannelStore } from './channels.slice';
import { useWhisperStore } from './whisperStore';

it('accepting an invite opens the DM, not a named group with the same two people', async () => {
	const make = (id: string, name: string) => ({ id, name, members: ['me', 'peer'] }) as Channel;
	const setActiveChannel = vi.fn();
	useAuthStore.setState({ user: { id: 'me', username: 'me' } as AuthUser });
	useChannelStore.setState({ channels: [make('group', 'media'), make('dm', '')], setActiveChannel });

	await useWhisperStore.getState().acceptInvite({
		sessionId: 's',
		initiatorId: 'peer',
		initiatorUsername: 'peer',
		pubKey: 'AQ==',
		expiryMode: 'session_only',
	});

	expect(setActiveChannel).toHaveBeenCalledTimes(1);
	expect(setActiveChannel.mock.calls[0][0].id).toBe('dm');
});
