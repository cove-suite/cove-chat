import { useEffect, useState } from 'react';

import { apiGetUser } from '@/api/client';
import { useAuthStore } from '@/store/store';

const BIO_TTL_MS = 60_000;

interface CachedBio {
	bio?: string;
	promise?: Promise<string>;
	at: number;
}

const bioCache = new Map<string, CachedBio>();

/** Fetches a user's account bio, sharing the request between hovers. */
function fetchUserBio(userId: string): Promise<string> {
	const now = Date.now();
	const cached = bioCache.get(userId);
	if (cached?.promise && now - cached.at < BIO_TTL_MS) return cached.promise;

	const promise = apiGetUser(userId)
		.then((u) => u.custom_msg ?? '')
		.catch(() => '');
	bioCache.set(userId, { promise, at: now });
	return promise;
}

/**
 * The signed-in user's bio is already in the auth store; anyone else's is loaded lazily from their public profile
 * (the channel payload carries it too when the server provides it, so no request is made in that case).
 */
export function useUserBio(userId: string | undefined, knownBio?: string): string | undefined {
	const ownBio = useAuthStore((s) => (userId && s.user?.id === userId ? (s.user.custom_msg ?? '') : undefined));
	const bio = knownBio ?? ownBio;
	const [fetched, setFetched] = useState<{ userId: string; bio: string } | null>(null);

	useEffect(() => {
		if (!userId || bio !== undefined) return;
		let alive = true;
		void fetchUserBio(userId).then((value) => {
			if (alive) setFetched({ userId, bio: value });
		});
		return () => {
			alive = false;
		};
	}, [userId, bio]);

	if (bio !== undefined) return bio;
	return fetched !== null && fetched.userId === userId ? fetched.bio : undefined;
}