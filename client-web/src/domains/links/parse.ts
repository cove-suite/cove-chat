import { LINK_PATH } from '@/lib/link-path';

export interface ChatLink {
	channelId: string;
	messageId?: string;
	call: boolean;
}

/** Null for anything that is not exactly one of the three link paths. */
export function parseLinkPath(path: string): ChatLink | null {
	const m = LINK_PATH.exec(path);
	return m ? { channelId: m[1], messageId: m[2], call: Boolean(m[3]) } : null;
}

/** The address that asks the desktop or phone app to open this link. */
export function appLinkUrl(origin: string, path: string): string {
	return `cove://open?server=${encodeURIComponent(origin)}&path=${encodeURIComponent(path)}`;
}
