import '../strings/register';
import { useState } from 'react';
import { Button } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { ModalShell } from '@/components/modal-shell';
import { useAuthStore } from '@/store/store';
import { useContactDetails } from '../hooks/use-contact-details';
import { NO_FIELDS, type FieldChoice } from '../utils/contact';
import { sendContactMessage } from '../utils/send-contact';
import { OwnCardFields } from './own-card-fields';

interface ContactConsentDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	botName: string;
	channelId: string;
}

/**
 * Asked when a bot's button requests the person's contact. It shows the card and one box per saved field (off by
 * default). Nothing is sent until "Share" is pressed, and what is sent is an ordinary, visible contact message in the
 * chat, so the person can always see what the bot was given. Cancel sends nothing.
 */
export function ContactConsentDialog({ open, onOpenChange, botName, channelId }: ContactConsentDialogProps) {
	const { t } = useTranslation();
	const me = useAuthStore((s) => s.user);
	const details = useContactDetails(open);
	const [choice, setChoice] = useState<FieldChoice>(NO_FIELDS);
	const [busy, setBusy] = useState(false);
	if (!me) return null;

	const share = async () => {
		setBusy(true);
		try {
			const ok = await sendContactMessage(channelId, { id: me.id, username: me.username, domain: me.domain }, { own: true, details: details.data, chosen: choice });
			if (ok) onOpenChange(false);
		} finally {
			setBusy(false);
		}
	};

	return (
		<ModalShell
			open={open}
			onOpenChange={onOpenChange}
			title={t('contacts.consent_title', { bot: botName })}
			size="sm"
			footer={
				<>
					<Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
						{t('common.cancel')}
					</Button>
					<Button onClick={() => void share()} disabled={busy || details.isLoading}>
						{t('contacts.consent_send')}
					</Button>
				</>
			}
		>
			<OwnCardFields user={me} details={details.data} choice={choice} onChoice={setChoice} note={t('contacts.consent_body', { bot: botName })} />
		</ModalShell>
	);
}

export default ContactConsentDialog;
