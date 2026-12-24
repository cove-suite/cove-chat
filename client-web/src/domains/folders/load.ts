import { createElement } from 'react';

import { FolderHost, FolderMenuItems, FolderRail, FolderTabs, UnreadFilter } from './components/folder-ui';
import type { FoldersProps } from './lazy';
import { folderStringsReady } from './strings/register';

function Views(props: FoldersProps) {
	switch (props.part) {
		case 'rail':
			return createElement(FolderRail);
		case 'tabs':
			return createElement(FolderTabs);
		case 'filter':
			return createElement(UnreadFilter);
		case 'host':
			return createElement(FolderHost, props);
		case 'menu':
			return createElement(FolderMenuItems, props);
	}
}

export async function load() {
	await folderStringsReady();
	return { default: Views };
}
