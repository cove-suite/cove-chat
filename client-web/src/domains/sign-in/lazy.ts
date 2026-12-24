import { lazy, type ComponentType } from 'react';

/** A sign-in view that loads when first needed, together with its words in the language in use. */
export const lazySignIn = <P extends object>(load: () => Promise<{ default: ComponentType<P> }>) =>
	lazy(async () => (await Promise.all([load(), import('./strings/register').then((r) => r.signInStringsReady())]))[0]);
