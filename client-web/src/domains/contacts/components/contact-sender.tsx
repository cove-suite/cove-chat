import { Suspense, lazy, useState } from 'react';

import type { Channel } from '@/types/api';
import { sendContactMessage } from '../utils/send-contact';
import type { CardTarget, ContactDetails, FieldChoice } from '../utils/contact';
import ContactPickerDialog from './contact-picker-dialog';

// Settings opens from the sheet's "Add your phone or email" link; it loads only then.
const SettingsModal = lazy(() => import('@/components/SettingsModal'));

interface ContactSenderProps {
	channel: Channel;
	replyToId?: string;
	/** Called after a card went out (the composer drops its reply). */
	onSent?: () => void;
	onClose: () => void;
}

/** The "Share a contact" dialog wired to the chat: it sends the cards into the channel and closes itself when done. */
export function ContactSender({ channel, replyToId, onSent, onClose }: ContactSenderProps) {
	const [settings, setSettings] = useState(false);
	const send = async (target: CardTarget, own: boolean, details?: ContactDetails, chosen?: FieldChoice): Promise<boolean> => {
		const ok = await sendContactMessage(channel.id, target, { own, details, chosen, replyToId });
		if (ok) onSent?.();
		return ok;
	};
	return (
		<>
			<ContactPickerDialog open={!settings} onOpenChange={(o) => !o && onClose()} channel={channel} onSend={send} onOpenSettings={() => setSettings(true)} />
			{settings && (
				<Suspense fallback={null}>
					<SettingsModal initialTab="account" onClose={() => setSettings(false)} />
				</Suspense>
			)}
		</>
	);
}

export default ContactSender;
