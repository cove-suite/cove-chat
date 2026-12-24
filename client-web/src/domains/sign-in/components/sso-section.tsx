import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconLink } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { isWails } from '@/utils/wails';
import { OpenServerPage } from '@/wailsjs/go/main/App';
import { apiSsoLink, apiSsoUnlink, type SecurityInfo } from '../api/sign-in.api';
import { goTo, serverAddress } from '../utils/sso';

type Provider = NonNullable<SecurityInfo['sso']>[number];

/** Settings, Sign-in: the server's providers, each connected to this account or not. */
export default function SsoSection({ providers, onChanged }: { providers: Provider[]; onChanged: () => void }) {
	const { t } = useTranslation();
	const [chosen, setChosen] = useState<Provider | null>(null);
	const name = chosen?.name ?? '';
	const connected = chosen?.connected === true;
	// Connecting only works in the browser that asked, so the desktop app sends the person to the web client.
	const inBrowser = isWails() && chosen !== null && !connected;

	return (
		<>
			<SettingsSection label={t('signin.sso')}>
				{providers.map((p) => (
					<SettingsRow key={p.id} className="py-3">
						<IconLink size={18} className="shrink-0 text-muted-foreground" />
						<div className="min-w-0 flex-1">
							<p dir="auto" className="truncate text-start text-sm font-medium text-foreground">
								{p.name}
							</p>
							<p className="text-xs text-muted-foreground">{t(p.connected ? 'signin.connected' : 'signin.not_connected')}</p>
						</div>
						<Button variant="outline" size="sm" onClick={() => setChosen(p)}>
							{t(p.connected ? 'signin.disconnect' : 'signin.connect')}
						</Button>
					</SettingsRow>
				))}
			</SettingsSection>

			<StepUpDialog
				open={chosen !== null && !inBrowser}
				onOpenChange={(open) => !open && setChosen(null)}
				title={t(connected ? 'signin.disconnect_title' : 'signin.connect_title', { name })}
				description={t(connected ? 'signin.disconnect_description' : 'signin.connect_description')}
				confirmLabel={t(connected ? 'signin.disconnect' : 'signin.connect')}
				destructive={connected}
				onSubmit={async ({ password }) => {
					if (connected) {
						await apiSsoUnlink(chosen!.id, password);
						toast.success(t('signin.disconnected_toast'));
						onChanged();
					} else {
						goTo(serverAddress((await apiSsoLink(chosen!.id, password)).url));
					}
				}}
			/>

			<ModalShell
				open={inBrowser}
				onOpenChange={(open) => !open && setChosen(null)}
				title={t('signin.connect_title', { name })}
				description={t('signin.connect_browser')}
				size="sm"
				footer={
					<>
						<Button variant="ghost" onClick={() => setChosen(null)}>
							{t('common.cancel')}
						</Button>
						<Button
							onClick={() => {
								OpenServerPage(serverAddress('/')).catch(() => toast.error(t('errors.unknown')));
								setChosen(null);
							}}
						>
							{t('signin.open_browser')}
						</Button>
					</>
				}
			>
				{null}
			</ModalShell>
		</>
	);
}
