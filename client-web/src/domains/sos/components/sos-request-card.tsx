import '../strings/register';
import { useState } from 'react';
import { Button } from '@cove-suite/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { IconLifeBuoy } from '@/components/icons/cove-extra-icons';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { mapPollMessage } from '@/domains/polls/utils/polls';
import { useAuthStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { useSafetyActions } from '../hooks/use-safety';

interface Props {
	msg: Message & { text?: string };
	channel: Channel;
}

/**
 * The request line in the chat: "{name} asked you to be an emergency contact" with Not now and Agree, until it is
 * answered; then it reads as a plain sentence. The person who asked sees "You asked {name}" and whether they agreed.
 */
export function SosRequestCard({ msg, channel }: Props) {
	const { t } = useTranslation();
	const bubble = useBubble();
	useClaimBubble(bubble, 'bleed');
	const qc = useQueryClient();
	const me = useAuthStore((s) => s.user?.id);
	const actions = useSafetyActions();
	const [busy, setBusy] = useState(false);
	const st = msg.sos_state;
	const asker = st?.user_id ?? msg.sender_id;
	const mine = asker === me;
	const other = channel.members?.find((id) => id !== asker);
	const nameOf = (id?: string) => (id && channel.member_names?.[id]) || t('chat.someone');
	const status = st?.status ?? 'waiting';

	const answer = async (accept: boolean) => {
		setBusy(true);
		try {
			if (accept) await actions.accept.mutateAsync(asker);
			else await actions.decline.mutateAsync(asker);
			// The sos_update that follows says the same; showing it now just saves the round trip.
			qc.setQueryData(['messages', channel.id], (old: any) => mapPollMessage(old, msg.id, (m: Message) => (m.sos_state ? { ...m, sos_state: { ...m.sos_state, status: accept ? 'accepted' : 'closed' } } : m)));
		} catch (e) {
			toast.error(e instanceof Error && e.message ? e.message : t('sos.card.failed'));
		} finally {
			setBusy(false);
		}
	};

	let title: string;
	let text: string;
	if (mine) {
		title = t('sos.request.you_asked', { name: nameOf(other) });
		text = status === 'accepted' ? t('sos.request.accepted_mine', { name: nameOf(other) }) : status === 'closed' ? t('sos.request.closed_mine', { name: nameOf(other) }) : t('sos.request.waiting_mine', { name: nameOf(other) });
	} else {
		title = t('sos.request.asked_you', { name: nameOf(asker) });
		text = status === 'accepted' ? t('sos.request.accepted', { name: nameOf(asker) }) : status === 'closed' ? t('sos.request.closed') : t('sos.request.body', { name: nameOf(asker) });
	}

	return (
		<div className="flex w-full min-w-0 flex-col gap-3 bg-card px-3.5 py-3 text-card-foreground" data-testid="sos-request" data-status={status}>
			<div className="flex items-center gap-2.5">
				<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive">
					<IconLifeBuoy size={18} />
				</span>
				<p className="text-[14.5px] font-bold leading-5" dir="auto">
					{title}
				</p>
			</div>
			<p className="text-[13.5px] leading-5 text-muted-foreground">{text}</p>
			{!mine && status === 'waiting' && (
				<div className="grid grid-cols-2 gap-2">
					<Button variant="outline" disabled={busy} onClick={() => void answer(false)}>
						{t('sos.request.decline')}
					</Button>
					<Button disabled={busy} onClick={() => void answer(true)}>
						{t('sos.request.accept')}
					</Button>
				</div>
			)}
			<span className="self-end text-[11px] text-muted-foreground">{bubble?.time}</span>
		</div>
	);
}
