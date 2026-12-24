import { create } from 'zustand';

import { useAuthStore } from '@/store/store';
import { apiListReminders } from '../api/reminders';
import { putReminder, sortReminders, type Reminder, type ReminderTarget } from '../utils/reminder';

/** What the "Pick a time" dialog is for: a new time for a waiting reminder (`id`) or a reminder for a message. */
export type PickerTarget = ReminderTarget & { id?: string; initialAt?: Date };

interface RemindersStore {
	/** The account the list belongs to; another account never sees it. */
	owner: string;
	items: Reminder[];
	picker: PickerTarget | null;
	/** Replaces the list with the server's. A failed load keeps what is there. */
	load: () => Promise<void>;
	put: (item: Reminder) => void;
	remove: (id: string) => void;
}

let latest = 0;

export const useRemindersStore = create<RemindersStore>((set, get) => ({
	owner: '',
	items: [],
	picker: null,
	load: async () => {
		const owner = useAuthStore.getState().user?.id ?? '';
		if (get().owner !== owner) set({ owner, items: [], picker: null });
		const seq = ++latest;
		try {
			const items = await apiListReminders();
			if (seq === latest) set({ items: sortReminders(items) });
		} catch {
			/* offline: the next connect or update retries */
		}
	},
	put: (item) => set((s) => ({ items: putReminder(s.items, item) })),
	remove: (id) => set((s) => ({ items: s.items.filter((r) => r.id !== id) })),
}));
