import { Suspense, useState, type ReactNode } from 'react';

import { lazyLocation } from '@/domains/location/lazy';
import type { BotButton } from '../types/bots.types';

/** The consent dialog for a bot's location request; loaded only when a button asks. */
const LocationConsentDialog = lazyLocation(() => import('@/domains/location/components/location-consent-dialog'));

/**
 * Handles bot buttons that ask for something (`request: "location"`). Pressing one opens a consent dialog; nothing is
 * shared before the person confirms in it.
 *
 * @returns `onRequest` for the button grid, and `dialog` to render once next to it.
 */
export function useButtonRequest(channelId: string, botName: string): { onRequest: (b: BotButton) => void; dialog: ReactNode } {
	const [open, setOpen] = useState(false);
	return {
		onRequest: (b) => {
			if (b.request === 'location') setOpen(true);
		},
		dialog: open ? (
			<Suspense fallback={null}>
				<LocationConsentDialog open={open} onOpenChange={setOpen} botName={botName} channelId={channelId} />
			</Suspense>
		) : null,
	};
}
