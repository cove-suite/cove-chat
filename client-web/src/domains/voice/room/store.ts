import { create } from 'zustand';
import { toast } from 'sonner';

import i18n from '@/i18n';
import { apiClient, request } from '@/api/client';
import { onWS, type CallErrorPayload } from '@/ws';
import { useAppStore, useAuthStore, useChannelStore } from '@/store/store';
import { useVoiceStore } from '@/store/voiceStore';
import type { Channel } from '@/types/api';
import './strings/register';
import { ROOM_ID } from './lazy';

export interface RoomPerson {
	user_id: string;
	username: string;
	avatar_id: string;
}

interface RoomState {
	/** Who is in the room, as the server last said. */
	people: RoomPerson[];
	/** The person a moderator is about to remove (asked first). */
	removing: RoomPerson | null;
}

export const useRoomStore = create<RoomState>(() => ({ people: [], removing: null }));

/** The `voice_state` event. */
export function onRoomState(payload: unknown): void {
	const p = payload as { channel_id?: string; users?: RoomPerson[] } | null;
	if (p?.channel_id !== ROOM_ID) return;
	useRoomStore.setState({ people: Array.isArray(p.users) ? p.users : [] });
}

/** Shows the room in the place of a chat. */
export function openRoom(): void {
	useChannelStore.getState().setActiveChannel(null);
	useAppStore.setState({ roomOpen: true });
}

export function closeRoom(): void {
	useAppStore.setState({ roomOpen: false });
}

export function removeFromRoom(userId: string): Promise<void> {
	return request<void>(apiClient.post('/api/voice/server-room/remove', { user_id: userId }));
}

/** The room as the call views expect a chat: just enough for the names and pictures of its tiles. */
export function roomChannel(people: RoomPerson[]): Channel {
	return {
		id: ROOM_ID,
		name: i18n.t('room.title'),
		is_private: false,
		creator_id: '',
		user_role: 0,
		created_at: '',
		members: people.map((p) => p.user_id),
		member_names: Object.fromEntries(people.map((p) => [p.user_id, p.username])),
		member_avatars: Object.fromEntries(people.map((p) => [p.user_id, p.avatar_id])),
	};
}

/** One notice per reason, however many times the server says it. */
const notice = (key: string) => toast.info(i18n.t(key), { id: key });

onWS('call_error', (raw) => {
	const p = raw as CallErrorPayload;
	if (p.channel_id !== ROOM_ID) return;
	if (p.error.includes('call is full')) notice('room.full');
	else if (p.error.includes('not a member')) notice('room.cannot_join');
});

onWS('call_ended', (raw) => {
	const p = raw as CallErrorPayload;
	if (p.channel_id !== ROOM_ID) return;
	if (p.reason === 'removed') notice('room.removed');
	else if (p.reason === 'server_room_off') notice('room.off');
});

// The server only replays the room when somebody is in it, so what was known ends with the connection.
onWS('close', () => useRoomStore.setState({ people: [] }));
useAuthStore.subscribe((s, prev) => {
	if (s.user?.id !== prev.user?.id) useRoomStore.setState({ people: [], removing: null });
});

// Opening any chat leaves the room view, and so does leaving the room. The call itself goes on.
useChannelStore.subscribe((s) => {
	if (s.activeChannel && useAppStore.getState().roomOpen) closeRoom();
});
useVoiceStore.subscribe((s, prev) => {
	if (prev.activeChannelId === ROOM_ID && s.activeChannelId !== ROOM_ID) {
		closeRoom();
		useRoomStore.setState({ removing: null });
	}
});
