import { toast } from 'sonner';

import i18n from '@/i18n';
import { isStaff } from '@/domains/admin/lib/roles';
import { useAuthStore } from '@/store/store';
import { openPlugins } from './nav';
import { pluginStringsReady } from './strings/register';

/**
 * A change to something a plugin owns is refused (409 `plugins.errors.owned`). Says so, with a way to the plugin for
 * staff. Returns false for any other error, so the caller reports it as usual.
 */
export function toastPluginOwned(err: unknown): boolean {
	if (!(err instanceof Error) || err.message !== 'plugins.errors.owned') return false;
	const id = (err as { data?: { details?: { plugin_id?: string } } }).data?.details?.plugin_id;
	const staff = isStaff(useAuthStore.getState().user?.server_role);
	void pluginStringsReady().then(() => {
		toast.error(i18n.t('plugins.errors.owned'), staff ? { action: { label: i18n.t('plugins.open'), onClick: () => openPlugins(id) } } : undefined);
	});
	return true;
}
