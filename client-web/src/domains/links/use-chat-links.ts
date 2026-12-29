import { useEffect, type ReactNode } from 'react';

import { BASE_URL } from '@/api/client';
import { LINK_PATH } from '@/lib/link-path';
import { isWails } from '@/utils/wails';
import { EventsOn } from '@/wailsjs/runtime/runtime';
import { useLinkOverlay } from './overlay';

/**
 * The path of a link to this server that a plain click on [event] should open in place, else null. Modified and
 * middle clicks, and links to other servers, keep their ordinary behaviour.
 */
export function inAppLinkPath(event: MouseEvent, serverUrl: string = BASE_URL): string | null {
	if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return null;
	const anchor = (event.target as Element).closest?.('[data-msg-id] a[href*="/c/"]') as HTMLAnchorElement | null;
	if (!anchor) return null;
	const url = new URL(anchor.href);
	const server = new URL(serverUrl || window.location.origin, window.location.origin).origin;
	if ((url.origin !== server && url.origin !== window.location.origin) || url.search || url.hash) return null;
	return LINK_PATH.test(url.pathname) ? url.pathname : null;
}

/** Opens links to chats while the signed-in app is on screen. Returns what to draw over it. */
export function useChatLinks(): ReactNode {
	useEffect(() => {
		const onClick = (event: MouseEvent) => {
			const path = inAppLinkPath(event);
			if (!path) return;
			event.preventDefault();
			void import('./open').then((m) => m.openFromApp(path));
		};
		document.addEventListener('click', onClick);
		// The desktop app holds a cove:// link until someone is here to take it: after sign-in and the passcode.
		let off: (() => void) | undefined;
		if (isWails()) {
			const take = () => void import('./desktop').then((m) => m.takeDeepLink());
			off = EventsOn('deeplink', take);
			take();
		}
		return () => {
			document.removeEventListener('click', onClick);
			off?.();
		};
	}, []);
	return useLinkOverlay((s) => s.node);
}
