/** Links to a chat: /c/<channel>, /c/<channel>/m/<message>, /c/<channel>/call. Small: it is in the entry chunk. */
export const LINK_PATH = /^\/c\/([A-Za-z0-9_-]{1,128})(?:\/m\/([A-Za-z0-9_-]{1,128})|\/(call))?$/;

const PENDING = 'cove_link';

/** The app connection page with its query (domains/apps): signing in returns to it too. Only this path, this origin. */
const CONNECT_PATH = /^\/connect\/app\?[^#]*$/;
export const returnsTo = (path: string) => LINK_PATH.test(path) || (path.length <= 8192 && CONNECT_PATH.test(path));

/** The link a signed-out person was on. Kept for this tab, because single sign-on leaves the page. */
export function pendingLink(): string | null {
	try {
		const path = sessionStorage.getItem(PENDING);
		return path && returnsTo(path) ? path : null;
	} catch {
		return null;
	}
}

export function setPendingLink(path: string | null): void {
	try {
		if (path) sessionStorage.setItem(PENDING, path);
		else sessionStorage.removeItem(PENDING);
	} catch {
		// Private mode: the address kept in the router state still works.
	}
}
