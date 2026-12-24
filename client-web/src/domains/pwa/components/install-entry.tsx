import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';
import { IconDownload } from '@cove-suite/icons';

import { ModalShell } from '@/components/modal-shell';
import { kept } from '../lib/install-prompt';
import { askInstall, installWay } from '../lib/pwa';

const follow = (changed: () => void) => {
	kept.changed = changed;
	return () => {
		kept.changed = undefined;
	};
};

/** "Install app" in the settings menu, only where the browser can do it and the app is not installed yet. */
export function InstallEntry() {
	const { t } = useTranslation();
	const way = installWay(useSyncExternalStore(follow, () => kept.prompt));
	const [steps, setSteps] = useState(false);
	if (!way) return null;
	return (
		<>
			<button
				type="button"
				onClick={() => (way === 'ask' ? void askInstall() : setSteps(true))}
				className="mb-0.5 flex w-full cursor-pointer select-none items-center gap-2.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-all hover:bg-accent/50 hover:text-foreground"
			>
				<IconDownload size={18} className="pointer-events-none shrink-0" />
				<span className="pointer-events-none">{t('settings_nav.install_app')}</span>
			</button>
			{steps && (
				<ModalShell open onOpenChange={setSteps} size="sm" title={t('settings_nav.install_app')} footer={<Button onClick={() => setSteps(false)}>{t('settings_nav.install_done')}</Button>}>
					<ol className="list-decimal space-y-2 ps-5 text-sm text-foreground">
						<li>{t('settings_nav.install_share')}</li>
						<li>{t('settings_nav.install_add')}</li>
						<li>{t('settings_nav.install_open')}</li>
					</ol>
				</ModalShell>
			)}
		</>
	);
}
