import { createElement } from 'react';

import { AlbumBody, type AlbumBodyProps } from './components/album-body';
import { DropAreas, type DropAreasProps } from './components/drop-areas';
import { SendWindow, type SendWindowProps } from './components/send-window';
import { useOutbox } from './store/outbox.store';
import { stringsReady } from './strings/register';
import { resetOutbox } from './send';
import { collapse } from './utils/collapse';
import { partsOf } from './utils/group';
import { partsLabel } from './utils/label';
import { albumPreview, forgetPreviews } from './utils/preview';
import { regroup } from './utils/regroup';

export type AlbumViewsProps =
	| ({ part: 'body' } & AlbumBodyProps)
	/** The line of a quoted or pinned message. */
	| { part: 'label'; parts: { text?: string; group_size?: number }[] }
	| ({ part: 'drop' } & DropAreasProps)
	| ({ part: 'window' } & SendWindowProps);

function View(props: AlbumViewsProps) {
	switch (props.part) {
		case 'body':
			return createElement(AlbumBody, props);
		case 'label':
			return createElement('span', { dir: 'auto' }, partsLabel(props.parts));
		case 'drop':
			return createElement(DropAreas, props);
		case 'window':
			return createElement(SendWindow, props);
	}
}

/** What the rest of the app reaches through lazy.ts. */
export const impl = {
	ready: stringsReady,
	View,
	collapse,
	partsOf,
	partsLabel,
	regroup,
	preview: albumPreview,
	/** Signed out or another account or server: nothing picked, waiting or read so far stays. */
	reset: () => {
		resetOutbox();
		forgetPreviews();
	},
	batches: () => useOutbox.getState().batches,
	picked: (channelId: string) => useOutbox.getState().picked[channelId],
	pick: (channelId: string, files: File[], asDocument: boolean) => useOutbox.getState().pick(channelId, files, asDocument),
	subscribe: (listener: () => void) =>
		useOutbox.subscribe((state, before) => {
			if (state.batches !== before.batches || state.picked !== before.picked) listener();
		}),
};

export type Impl = typeof impl;
