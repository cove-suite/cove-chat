import { useEffect } from 'react';

import { useAuthStore } from '@/store/store';
import type { Channel } from '@/types/api';
import { isSavedChannel } from '@/utils/channel';
import { onWS } from '@/ws';
import { useRemindersStore } from '../store/reminders.store';
import { ReminderDialog } from './reminder-dialog';
import { ReminderList } from './reminder-list';

export function ReminderHost({ channel }: { channel: Channel }) {
	const saved = isSavedChannel(channel);
	const me = useAuthStore((s) => s.user?.id);
	const items = useRemindersStore((s) => (s.owner === me ? s.items : null));
	const picker = useRemindersStore((s) => s.picker);

	// The list is only read where it shows: in Saved Messages, again after a reconnect and after every change.
	useEffect(() => {
		if (!saved) return;
		const load = () => void useRemindersStore.getState().load();
		load();
		const offOpen = onWS('open', load);
		const offUpdate = onWS('reminder_update', load);
		return () => {
			offOpen();
			offUpdate();
		};
	}, [saved, me]);

	// A dialog asked for in one chat does not follow into another.
	useEffect(() => () => useRemindersStore.setState({ picker: null }), [channel.id]);

	return (
		<>
			{saved && items && <ReminderList items={items} />}
			{picker && <ReminderDialog target={picker} onClose={() => useRemindersStore.setState({ picker: null })} />}
		</>
	);
}
