import { toast } from 'sonner';

import i18n from '@/i18n';
import { TakeDeepLink } from '@/wailsjs/go/main/App';
import { openFromApp } from './open';
import { linkStringsReady } from './strings/register';

/** Takes the cove:// link the desktop app is holding, if any. The app has already checked it and the server. */
export async function takeDeepLink(): Promise<void> {
	const link = await TakeDeepLink().catch(() => null);
	if (link?.other_host) {
		await linkStringsReady();
		toast.info(i18n.t('links.other_server', { host: `\u2068${link.other_host}\u2069` }));
	} else if (link?.path) {
		openFromApp(link.path);
	}
}
