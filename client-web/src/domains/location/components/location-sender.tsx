import { sendLocationMessage } from '../utils/send-location';
import type { LocationDraft } from '../utils/location';
import LocationPickerDialog from './location-picker-dialog';

interface LocationSenderProps {
	channelId: string;
	replyToId?: string;
	/** Called after a location went out (the composer drops its reply). */
	onSent?: () => void;
	onClose: () => void;
}

/** The "Share a location" dialog wired to the chat: it sends the pick into the channel and closes itself when done. */
export function LocationSender({ channelId, replyToId, onSent, onClose }: LocationSenderProps) {
	const send = async (draft: LocationDraft): Promise<boolean> => {
		const ok = await sendLocationMessage(channelId, draft, replyToId);
		if (ok) onSent?.();
		return ok;
	};
	return <LocationPickerDialog open onOpenChange={(o) => !o && onClose()} onSend={send} />;
}

export default LocationSender;
