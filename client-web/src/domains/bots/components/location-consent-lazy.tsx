import { lazy } from 'react';

/** The consent dialog for a bot's location request; loaded only when a button asks. */
export const LocationConsentDialog = lazy(() =>
	import('@/domains/location/components/location-consent-dialog').then((m) => ({ default: m.LocationConsentDialog })),
);
