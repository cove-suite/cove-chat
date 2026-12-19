import { useQueries } from '@tanstack/react-query';

import { apiGetUser } from '@/api/client';

/**
 * Usernames for ids: the chat's own member names first, then the live profile (same cache as contact cards) for
 * anyone who is not a member of this chat. An id that is not resolved yet (loading or failed) is simply missing.
 */
export function useUserNames(ids: string[], known: Record<string, string> | undefined): Record<string, string> {
	const missing = ids.filter((id) => !known?.[id]);
	const results = useQueries({
		queries: missing.map((id) => ({ queryKey: ['users', 'card', id], queryFn: () => apiGetUser(id), staleTime: 60_000, retry: false })),
	});
	const out: Record<string, string> = {};
	for (const id of ids) if (known?.[id]) out[id] = known[id];
	missing.forEach((id, i) => {
		const u = results[i]?.data;
		if (u && u.status !== 'deleted' && u.username) out[id] = u.username;
	});
	return out;
}
