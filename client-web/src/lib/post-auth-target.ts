import type { Location } from 'react-router-dom';
import { pendingLink, returnsTo } from './link-path';

/**
 * Where to go once signed in. RequireAuth sends a signed-out visitor to /login and remembers the page in
 * `location.state.from`; an invite link (/join/<code>) is the one such page worth returning to, because the invite is
 * the whole reason for the visit. A link to a chat (see link-path.ts) is the other, and it is also remembered for the
 * ways of signing in that lose the state. Everything else lands on the app root.
 */
export function postAuthTarget(state: unknown): string {
	const from = (state as { from?: Partial<Location> } | null | undefined)?.from;
	const path = typeof from?.pathname === 'string' ? from.pathname : '';
	// The connect page means nothing without its query.
	const target = path === '/connect/app' ? path + (from?.search ?? '') : path;
	return /^\/join\/[^/]+\/?$/.test(path) || returnsTo(target) ? target : (pendingLink() ?? '/');
}
