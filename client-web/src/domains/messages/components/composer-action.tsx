import { IconLoader } from '@cove-suite/icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { DeleteChatModal } from '@/components/Chat/DeleteChatModal';
import { startBotChat } from '@/domains/bots/utils/start-bot-chat';
import { BOTTOM_BAR_HEIGHT_CLASS } from '@/lib/layout';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import type { Channel } from '@/types/api';
import type { ComposerActionReason } from '../utils/composer-restriction';

interface Props {
	reason: ComposerActionReason;
	channel: Channel;
	/** The other person or bot of the direct chat. */
	peerId: string;
}

/**
 * Stands in for the composer where one action is all there is to do: the whole bar is the button, with only the name
 * of the action in the middle. Any action that replaces the message box uses this bar.
 */
export function ComposerAction({ reason, channel, peerId }: Props) {
	const { t } = useTranslation();
	const relationshipAction = useAuthStore((s) => s.relationshipAction);
	const [busy, setBusy] = useState(false);
	const [deleting, setDeleting] = useState(false);

	const run = async () => {
		if (reason === 'deleted') {
			setDeleting(true);
			return;
		}
		setBusy(true);
		try {
			await relationshipAction(peerId, 'unblock');
			// Restarting a bot also tells it the person is back, like its Start button.
			if (reason === 'blockedBot') await startBotChat({ id: peerId, username: channel.member_names?.[peerId] ?? '' });
		} catch (err) {
			toast.error(err instanceof Error && err.message ? err.message : t('bots.composer.failed'));
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<button
				type="button"
				data-testid="composer-action"
				disabled={busy}
				onClick={() => void run()}
				className={cn(
					'relative z-10 flex w-full shrink-0 items-center justify-center gap-2 border-t border-border/50 bg-secondary px-4 text-sm font-semibold uppercase tracking-wide text-destructive transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60',
					BOTTOM_BAR_HEIGHT_CLASS,
				)}
			>
				{busy && <IconLoader className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
				{t(`composerAction.${reason}`)}
			</button>
			{deleting && <DeleteChatModal channel={channel} isOpen onClose={() => setDeleting(false)} />}
		</>
	);
}
