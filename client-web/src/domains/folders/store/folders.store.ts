import { create } from 'zustand';

/** The part of chat folders the first bundle needs; loading, saving and drawing them are lazy. */
export interface Folder {
	id: string;
	name: string;
	icon: string;
	channel_ids: string[];
}

export interface FolderState {
	version: number;
	folders: Folder[];
}

/** One local edit. It must give the same result when applied twice. */
export type FolderChange = (folders: Folder[]) => Folder[];

export interface FoldersStore {
	/** The account the list belongs to; another one starts empty. */
	owner?: string;
	/** What is shown: the server's list with the edits still on their way applied to it. */
	folders: Folder[];
	confirmed: FolderState | null;
	pending: FolderChange[];
	unreadOnly: boolean;
	/** The open folder editor: `id` edits that folder, otherwise a new one (`chatId` starts it with that chat). */
	editor: { id?: string; chatId?: string } | null;
}

export const useFoldersStore = create<FoldersStore>(() => ({ folders: [], confirmed: null, pending: [], unreadOnly: false, editor: null }));
