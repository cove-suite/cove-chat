import { lazy, type RefObject } from 'react';

import type { Channel } from '@/types/api';

export type FoldersProps =
	| { part: 'rail' | 'tabs' | 'filter' }
	/** Loads the list and holds the editor; `swipeArea` turns sideways swipes into tab changes. */
	| { part: 'host'; swipeArea?: RefObject<HTMLElement | null> }
	/** The folder entries of a chat's context menu. */
	| { part: 'menu'; ch: Channel };

/** Every folder view, loaded on first use together with its words. One component keeps the first bundle small. */
export const Folders = lazy(() => import('./load').then((m) => m.load()));
