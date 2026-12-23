import { useEffect, useState } from 'react';

import { apiGetUser } from '@/api/client';
import { useAuthStore } from '@/store/store';

const BIO_TTL_MS = 60_000;

interface CachedBio {
	promise: Promise<string | undefined>;
	at: number;
}

const bioCache = new Map<string, CachedBio>();
/** The account the cached bios were loaded for: signing into another one starts from an empty cache. */
let cacheViewer: string | undefined;

/**
 * Fetches a user's account bio, sharing the request between hovers. Resolves to undefined when the request fails; a
 * failure is not cached, so the next hover asks again.
 */
function fetchUserBio(viewerId: string | undefined, userId: string): Promise<string | undefined> {
	if (viewerId !== cacheViewer) {
		bioCache.clear();
		cacheViewer = viewerId;
	}
	const now = Date.now();
	const cached = bioCache.get(userId);
	if (cached && now - cached.at < BIO_TTL_MS) return cached.promise;

	const promise: Promise<string | undefined> = apiGetUser(userId)
		.then((u) => u.custom_msg ?? '')
		.catch(() => {
			if (bioCache.get(userId)?.promise === promise) bioCache.delete(userId);
			return undefined;
		});
	bioCache.set(userId, { promise, at: now });
	return promise;
}

/**
 * The signed-in user's bio is already in the auth store; anyone else's is loaded lazily from their public profile.
 */
export function useUserBio(userId: string | undefined): string | undefined {
	const viewerId = useAuthStore((s) => s.user?.id);
	const ownBio = useAuthStore((s) => (userId && s.user?.id === userId ? (s.user.custom_msg ?? '') : undefined));
	const [fetched, setFetched] = useState<{ userId: string; bio: string | undefined } | null>(null);

	useEffect(() => {
		if (!userId || ownBio !== undefined) return;
		let alive = true;
		void fetchUserBio(viewerId, userId).then((value) => {
			if (alive) setFetched({ userId, bio: value });
		});
		return () => {
			alive = false;
		};
	}, [viewerId, userId, ownBio]);

	if (ownBio !== undefined) return ownBio;
	return fetched !== null && fetched.userId === userId ? fetched.bio : undefined;
}
