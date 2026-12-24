import { lazy } from 'react';

/** The call id of the open room. It is not a channel. */
export const ROOM_ID = 'server-room';

/** Every open room view and its events, loaded on first use together with its words. */
export const loadRoom = () =>
	import('./load').then(async (m) => {
		await m.roomStringsReady();
		return m;
	});
export const Room = lazy(loadRoom);
