import { Suspense, useEffect } from 'react';

import { useAppStore } from '@/store/store';
import { lazySos } from '../lazy';
import { useSosSupported } from '../hooks/use-safety';
import { refreshActiveSos, useActiveSos } from '../store/active-sos';
import { closeSosDialog, useSosDialog } from '../store/sos-ui';

const SosActiveBar = lazySos(() => import('./sos-active-bar'));
const SosSendDialog = lazySos(() => import('./sos-send-dialog'));

/**
 * Mounted once at the top of the app. It restores a running SOS when the app loads or the socket reconnects, shows
 * the active bar on every screen while one is running, and draws the send dialog (opened from the profile menu and
 * from Settings > Safety). Costs nothing while the server has SOS off.
 */
export function SosHost() {
	const supported = useSosSupported();
	const wsState = useAppStore((s) => s.wsState);
	const running = useActiveSos((s) => !!s.sos);
	const dialogOpen = useSosDialog((s) => s.open);

	useEffect(() => {
		if (supported && wsState === 'connected') void refreshActiveSos();
	}, [supported, wsState]);

	if (!supported) return null;
	return (
		<Suspense fallback={null}>
			{running && <SosActiveBar />}
			{dialogOpen && <SosSendDialog open onOpenChange={(o) => !o && closeSosDialog()} />}
		</Suspense>
	);
}

export default SosHost;
