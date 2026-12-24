import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
	listeners: new Map<string, Set<(payload: unknown) => void>>(),
	join: vi.fn(),
	post: vi.fn(),
	info: vi.fn(),
	error: vi.fn(),
}));
vi.mock('@/ws', () => ({
	onWS: (type: string, cb: (payload: unknown) => void) => {
		if (!h.listeners.has(type)) h.listeners.set(type, new Set());
		h.listeners.get(type)!.add(cb);
		return () => h.listeners.get(type)!.delete(cb);
	},
	wsSendReadReceipt: vi.fn(),
}));
vi.mock('@/hooks/useVoiceChat', () => ({ useVoiceChat: () => ({ startCall: h.join }) }));
vi.mock('@/components/Avatar', () => ({ Avatar: ({ userId }: { userId: string }) => <i data-testid={`avatar-${userId}`} /> }));
vi.mock('@/components/Voice/VoiceCallStage', () => ({ VoiceCallStage: () => null }));
vi.mock('@/components/Voice/VoiceChatPanel', () => ({ VoiceChatPanel: () => null }));
vi.mock('sonner', () => ({ toast: { info: h.info, error: h.error } }));

import { useAppStore, useChannelStore } from '@/store/store';
import { useVoiceStore } from '@/store/voiceStore';
import Room from './room';
import { onRoomState, roomChannel, useRoomStore } from './store';

const emit = (type: string, payload: unknown) => act(() => h.listeners.get(type)?.forEach((cb) => cb(payload)));
const person = (id: string, username: string) => ({ user_id: id, username, avatar_id: '' });
const state = (...users: ReturnType<typeof person>[]) => act(() => onRoomState({ channel_id: 'server-room', users }));

beforeEach(() => {
	vi.clearAllMocks();
	h.join.mockImplementation(async () => useVoiceStore.setState({ activeChannelId: 'server-room', isActive: true }));
	useVoiceStore.setState({ activeChannelId: null, isActive: false });
	useAppStore.setState({ roomOpen: false });
	useRoomStore.setState({ people: [], removing: null });
});

describe('open room row', () => {
	it('is quiet while nobody is in it, and lists who is', () => {
		render(<Room part="row" collapsed={false} />);
		expect(screen.getByText('Nobody is here')).toBeTruthy();
		state(person('a', 'Sara'), person('b', 'Amir'), person('c', 'Mina'));
		expect(screen.getByText('Sara, Amir, and Mina')).toBeTruthy();
		expect(screen.getByTestId('avatar-c')).toBeTruthy();
		state();
		expect(screen.getByText('Nobody is here')).toBeTruthy();
	});

	it('joins and shows the room, and leaving closes the view again', async () => {
		render(<Room part="row" collapsed={false} />);
		fireEvent.click(screen.getByRole('button', { name: 'Join' }));
		await waitFor(() => expect(useAppStore.getState().roomOpen).toBe(true));
		expect(h.join).toHaveBeenCalledWith('server-room');
		expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
		act(() => useVoiceStore.setState({ activeChannelId: null, isActive: false }));
		expect(useAppStore.getState().roomOpen).toBe(false);
	});

	it('does not show the room when joining did not happen', async () => {
		h.join.mockResolvedValue(undefined);
		render(<Room part="row" collapsed={false} />);
		await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Join' })));
		expect(useAppStore.getState().roomOpen).toBe(false);
	});

	it('gives way to a chat that is opened', () => {
		useAppStore.setState({ roomOpen: true });
		act(() => useChannelStore.setState({ activeChannel: { id: 'c1' } as never }));
		expect(useAppStore.getState().roomOpen).toBe(false);
		act(() => useChannelStore.setState({ activeChannel: null }));
	});
});

describe('open room events', () => {
	it('says why the server ended or refused the call', () => {
		emit('call_ended', { channel_id: 'server-room', reason: 'removed' });
		emit('call_ended', { channel_id: 'server-room', reason: 'server_room_off' });
		emit('call_error', { channel_id: 'server-room', error: 'call is full' });
		expect(h.info.mock.calls.map((c) => c[1].id)).toEqual(['room.removed', 'room.off', 'room.full']);
	});

	it('keeps quiet about other calls', () => {
		emit('call_ended', { channel_id: 'c1', reason: 'removed' });
		emit('call_error', { channel_id: 'c1', error: 'call is full' });
		expect(h.info).not.toHaveBeenCalled();
	});

	it('forgets who was there when the connection closes', () => {
		state(person('a', 'Sara'));
		emit('close', 1006);
		expect(useRoomStore.getState().people).toEqual([]);
	});

	it('gives the call views the names of the people', () => {
		expect(roomChannel([person('a', 'Sara')])).toMatchObject({ id: 'server-room', name: 'Open room', member_names: { a: 'Sara' } });
	});
});
