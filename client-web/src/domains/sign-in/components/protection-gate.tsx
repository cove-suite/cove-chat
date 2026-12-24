import { Suspense, type ReactNode } from 'react';

import { lazySignIn } from '../lazy';
import { useProtectionStore } from '../store/protection.store';

const ProtectPrompt = lazySignIn(() => import('./protect-prompt'));

/** Wraps the signed-in app: past the server's due date it is not loaded, only "Protect your account" is. */
export function ProtectionGate({ children }: { children: ReactNode }) {
	const blocked = useProtectionStore((s) => s.blocked);
	return (
		<>
			{blocked ? null : children}
			<Suspense fallback={null}>
				<ProtectPrompt />
			</Suspense>
		</>
	);
}
