import '../strings/register';
import { useState } from 'react';
import { Button } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ModalShell } from '@/components/modal-shell';
import { geolocationAvailable, getCurrentFix } from '../utils/geolocate';
import { geoErrorKey } from '../utils/location';
import { sendLocationMessage } from '../utils/send-location';

interface LocationConsentDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	botName: string;
	channelId: string;
}

/**
 * Asked when a bot's button requests the person's location. Nothing is read until "Send my current location" is
 * pressed, and what is sent is an ordinary, visible location message in the chat, so the person can always see what
 * the bot was given. Cancel sends nothing.
 */
export function LocationConsentDialog({ open, onOpenChange, botName, channelId }: LocationConsentDialogProps) {
	const { t } = useTranslation();
	const [busy, setBusy] = useState(false);
	const geoOk = geolocationAvailable();

	const share = async () => {
		setBusy(true);
		try {
			const f = await getCurrentFix();
			if (await sendLocationMessage(channelId, { lat: f.lat, lng: f.lng, acc: f.acc })) onOpenChange(false);
		} catch (err) {
			toast.error(t(geoErrorKey(err as { code?: number })));
		} finally {
			setBusy(false);
		}
	};

	return (
		<ModalShell
			open={open}
			onOpenChange={onOpenChange}
			title={t('location.consent_title', { bot: botName })}
			size="sm"
			footer={
				<>
					<Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
						{t('common.cancel')}
					</Button>
					<Button onClick={() => void share()} disabled={busy || !geoOk}>
						{busy ? t('location.locating') : t('location.consent_send')}
					</Button>
				</>
			}
		>
			<p className="text-sm text-muted-foreground">{geoOk ? t('location.consent_body', { bot: botName }) : t('location.errors.unsupported')}</p>
		</ModalShell>
	);
}

export default LocationConsentDialog;
