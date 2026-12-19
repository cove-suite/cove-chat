import { Suspense, useState, type ReactNode } from 'react';

import { lazyContacts } from '@/domains/contacts/lazy';
import { lazyLocation } from '@/domains/location/lazy';
import type { BotButton } from '../types/bots.types';

/** The consent dialogs for a bot's requests; each is loaded only when a button asks. */
const LocationConsentDialog = lazyLocation(() => import('@/domains/location/components/location-consent-dialog'));
const ContactConsentDialog = lazyContacts(() => import('@/domains/contacts/components/contact-consent-dialog'));

/**
 * Handles bot buttons that ask for something (`request: "location"` or `"contact"`). Pressing one opens a consent
 * dialog; nothing is shared before the person confirms in it.
 *
 * @returns `onRequest` for the button grid, and `dialog` to render once next to it.
 */
export function useButtonRequest(channelId: string, botName: string): { onRequest: (b: BotButton) => void; dialog: ReactNode } {
	const [open, setOpen] = useState<'location' | 'contact' | null>(null);
	const close = (o: boolean) => !o && setOpen(null);
	return {
		onRequest: (b) => {
			if (b.request === 'location' || b.request === 'contact') setOpen(b.request);
		},
		dialog: open ? (
			<Suspense fallback={null}>
				{open === 'location' ? (
					<LocationConsentDialog open onOpenChange={close} botName={botName} channelId={channelId} />
				) : (
					<ContactConsentDialog open onOpenChange={close} botName={botName} channelId={channelId} />
				)}
			</Suspense>
		) : null,
	};
}
