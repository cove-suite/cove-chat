import { IconBot, IconDumbbell, IconFolder, IconHome, IconLaptop, IconMusic, IconPlane, IconStar, IconUsers } from '@cove-suite/icons';

/** The icons a folder can have; the server refuses any other name. */
export const FOLDER_ICONS = {
	folder: IconFolder,
	home: IconHome,
	laptop: IconLaptop,
	star: IconStar,
	users: IconUsers,
	bot: IconBot,
	music: IconMusic,
	plane: IconPlane,
	dumbbell: IconDumbbell,
};

export type FolderIcon = keyof typeof FOLDER_ICONS;

export const folderIcon = (name: string) => FOLDER_ICONS[name as FolderIcon] ?? IconFolder;
