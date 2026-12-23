// tab-notify.test.ts
import { describe, expect, it } from 'vitest';
import { MUTE_FOREVER } from '@/domains/channels/utils/chat-prefs';
import { hasUnseenMessages, hasUnseenWhisperMessages, hasPendingWhisperInvite } from '@/utils/tab-notify';

const ch = (over: { archived?: boolean; unread_count?: number; muted_until?: string | null }) => ({
	archived: over.archived,
	unread_count: over.unread_count,
	muted_until: over.muted_until,
});

describe('hasPendingWhisperInvite', () => {
	it('is false when no invite is pending', () => {
		expect(hasPendingWhisperInvite(null)).toBe(false);
		expect(hasPendingWhisperInvite(undefined)).toBe(false);
	});

	it('is true while an incoming Whisper session request is pending', () => {
		expect(hasPendingWhisperInvite({ sessionId: 's1', initiatorId: 'peer', initiatorUsername: 'peer' })).toBe(true);
	});
});

describe('hasUnseenMessages', () => {
	it('is false for an empty or fully-read list', () => {
		expect(hasUnseenMessages([])).toBe(false);
		expect(hasUnseenMessages([ch({ unread_count: 0 }), ch({})])).toBe(false);
	});

	it('is true when any chat has unseen messages', () => {
		expect(hasUnseenMessages([ch({ unread_count: 0 }), ch({ unread_count: 2 })])).toBe(true);
	});

	it('ignores unread in archived chats (the sidebar shows those separately)', () => {
		expect(hasUnseenMessages([ch({ archived: true, unread_count: 5 })])).toBe(false);
	});

	it('ignores unread in muted chats — muting suppresses the tab notification', () => {
		expect(hasUnseenMessages([ch({ unread_count: 1, muted_until: MUTE_FOREVER })])).toBe(false);
		expect(hasUnseenMessages([ch({ unread_count: 2 }), ch({ unread_count: 1 })])).toBe(true);
	});

	it('counts a chat again once its mute has expired', () => {
		expect(hasUnseenMessages([ch({ unread_count: 1, muted_until: '2020-01-01T00:00:00Z' })])).toBe(true);
	});
});

describe('hasUnseenWhisperMessages', () => {
	const dm = (over: { archived?: boolean; muted_until?: string | null } = {}) => ({
		name: '',
		members: ['me', 'peer'],
		archived: over.archived,
		muted_until: over.muted_until,
	});

	it('is false with no unread whispers', () => {
		expect(hasUnseenWhisperMessages(0, 'peer', [dm()])).toBe(false);
	});

	it('is true for unseen Whisper messages in an open DM', () => {
		expect(hasUnseenWhisperMessages(1, 'peer', [dm()])).toBe(true);
	});

	it('ignores muted or archived Whisper DMs', () => {
		expect(hasUnseenWhisperMessages(1, 'peer', [dm({ muted_until: MUTE_FOREVER })])).toBe(false);
		expect(hasUnseenWhisperMessages(1, 'peer', [dm({ archived: true })])).toBe(false);
	});
});