import { lazy, type ComponentType } from 'react';

/**
 * A contacts view that loads when first needed. It also waits for the contact words of the language in use (they are
 * not part of the main translation files), so the first draw is already translated.
 */
export const lazyContacts = <P extends object>(load: () => Promise<{ default: ComponentType<P> }>) =>
	lazy(async () => (await Promise.all([load(), import('./strings/register').then((r) => r.contactStringsReady())]))[0]);
