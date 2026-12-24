import { toast } from 'sonner';

import i18n from '@/i18n';
import { useAppStore } from '@/store/store';
import { commitFolders } from '../api/folders';
import { useFoldersStore, type Folder } from '../store/folders.store';
import { insertFolder, removeFolder } from '../utils/folders';

/** Deletes a folder (its chats stay) and offers to bring it back. */
export function deleteFolder(folder: Folder) {
	const index = useFoldersStore.getState().folders.findIndex((f) => f.id === folder.id);
	if (useAppStore.getState().sidebarTab === `folder:${folder.id}`) useAppStore.getState().setSidebarTab('all');
	void commitFolders(removeFolder(folder.id));
	toast(i18n.t('folders.deleted', { name: folder.name }), {
		action: { label: i18n.t('folders.undo'), onClick: () => void commitFolders(insertFolder(folder, index)) },
	});
}
