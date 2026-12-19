import { lazy, type ComponentType } from 'react';

/**
 * An SOS view that loads when first needed. It also waits for the SOS words of the language in use (they are not part
 * of the main translation files), so the first draw is already translated.
 */
export const lazySos = <P extends object>(load: () => Promise<{ default: ComponentType<P> }>) =>
	lazy(async () => (await Promise.all([load(), import('./strings/register').then((r) => r.sosStringsReady())]))[0]);
