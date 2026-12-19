import { useQuery } from '@tanstack/react-query';

import { apiGetUser } from '@/api/client';

/** What a card shows of the person on it, read live so it never goes stale. */
export type CardUser =
	| { state: 'loading' }
	| { state: 'deleted' }
	| { state: 'ready'; username: string; domain: string; avatarId?: string; remote: boolean; isBot: boolean };

/**
 * The live profile (name, picture, server) of the account a card names. An account that was deleted, or that this
 * server can no longer find, reads as `deleted`: the card then shows "Deleted account" and no actions.
 */
export function useCardUser(userId: string): CardUser {
	const q = useQuery({ queryKey: ['users', 'card', userId], queryFn: () => apiGetUser(userId), staleTime: 60_000, retry: false });
	if (q.isError) return { state: 'deleted' };
	const u = q.data;
	if (!u) return { state: 'loading' };
	if (u.status === 'deleted') return { state: 'deleted' };
	return { state: 'ready', username: u.username, domain: u.domain, avatarId: u.avatar_id, remote: !!u.is_remote, isBot: !!u.is_bot };
}
