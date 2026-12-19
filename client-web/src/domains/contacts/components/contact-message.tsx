import '../strings/register';
import { useState } from 'react';
import { IconAtSign, IconCopy, IconGlobe, IconPhone, IconUser, IconUserPlus, IconMessageSquare } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Avatar } from '@/components/Avatar';
import { IconContact } from '@/components/icons/cove-extra-icons';
import { UserProfileModal } from '@/components/UserProfileModal';
import { useOpenDirectMessage } from '@/domains/channels/hooks/use-open-direct-message';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { getRelationState } from '@/domains/relationships/utils/relation-state';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { useCardUser } from '../hooks/use-card-user';
import { mailHref, parseContactBody, shownAddress, telHref } from '../utils/contact';

interface ContactMessageProps {
	msg: Message & { text?: string };
	/** The chat the card is in (kept for the same call shape as the other message bodies). */
	channel?: Channel;
}

const ACTION = 'flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap px-2 py-1.5 text-[13px] font-semibold hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)] disabled:cursor-default disabled:opacity-60';

/**
 * The body of a `contact` message: the person's picture and name (read live, so it never goes stale), their server
 * for someone of another server, and the actions Message and Add friend or View profile. Phone and email rows, each
 * with copy and a `tel:` or `mailto:` link, appear only on the sender's own card and only when it carries them (the
 * server's `self` flag, never the body, says whose card it is). A deleted account reads "Deleted account" with no
 * actions.
 */
export function ContactMessage({ msg }: ContactMessageProps) {
	const { t } = useTranslation();
	const bubble = useBubble();
	useClaimBubble(bubble, 'inline');
	const me = useAuthStore((s) => s.user);
	const relationships = useAuthStore((s) => s.relationships);
	const incoming = useAuthStore((s) => s.incomingRequests);
	const relationshipAction = useAuthStore((s) => s.relationshipAction);
	const openDm = useOpenDirectMessage();
	const body = parseContactBody(msg.text);
	const card = useCardUser(body?.user_id ?? '');
	const [profileOpen, setProfileOpen] = useState(false);
	const [busy, setBusy] = useState(false);

	if (!body) return <p className="text-sm opacity-80">{t('contacts.invalid')}</p>;

	const deleted = card.state === 'deleted';
	const name = card.state === 'ready' ? card.username : body.username;
	const domain = card.state === 'ready' ? card.domain : body.domain;
	const remote = card.state === 'ready' ? card.remote : domain !== me?.domain;
	const mine = body.user_id === me?.id;
	const relation = getRelationState(body.user_id, relationships, incoming);
	const canAddFriend = !mine && !remote && relation === 'none' && !(card.state === 'ready' && card.isBot);
	const own = msg.sender_id === me?.id;
	// Phone and email only ever come with the sender's own card, and only the server can say that.
	const showDetails = msg.self === true && !deleted;

	const copy = (value: string) => {
		void navigator.clipboard?.writeText(value).then(() => toast.success(t('contacts.copied')));
	};
	const act = async (fn: () => Promise<unknown>) => {
		setBusy(true);
		try {
			await fn();
		} catch {
			toast.error(t('contacts.errors.failed'));
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="flex w-[280px] max-w-full min-w-0 flex-col" data-testid="contact-bubble">
			<div className="flex items-center gap-3">
				{deleted ? (
					<span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,currentColor_10%,transparent)]" aria-hidden>
						<IconUser size={20} />
					</span>
				) : (
					<Avatar userId={body.user_id} avatarId={card.state === 'ready' ? card.avatarId : undefined} size={44} />
				)}
				<div className="min-w-0 flex-1">
					<p className="truncate text-[15px] font-semibold leading-5" dir="auto">
						{deleted ? t('contacts.deleted') : name}
					</p>
					{!deleted && (
						<p className="flex items-center gap-1 truncate text-[13px] leading-5 opacity-75" dir="ltr">
							{remote && <IconGlobe size={13} className="shrink-0" />}
							<span className="truncate">{remote ? shownAddress(name, domain, me?.domain) : domain}</span>
						</p>
					)}
				</div>
				<IconContact size={18} className="shrink-0 opacity-70" />
			</div>

			{showDetails && (body.phone || body.email) && (
				<div className="mt-2.5 space-y-1.5">
					{body.phone && (
						<div className="flex items-center gap-2 text-[14px]">
							<IconPhone size={16} className="shrink-0 opacity-75" />
							<a href={telHref(body.phone)} className="min-w-0 flex-1 truncate hover:underline" dir="ltr">
								{body.phone}
							</a>
							<button type="button" className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100" aria-label={t('contacts.copy_phone')} onClick={() => copy(body.phone ?? '')}>
								<IconCopy size={15} />
							</button>
						</div>
					)}
					{body.email && (
						<div className="flex items-center gap-2 text-[14px]">
							<IconAtSign size={16} className="shrink-0 opacity-75" />
							<a href={mailHref(body.email)} className="min-w-0 flex-1 truncate hover:underline" dir="ltr">
								{body.email}
							</a>
							<button type="button" className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100" aria-label={t('contacts.copy_email')} onClick={() => copy(body.email ?? '')}>
								<IconCopy size={15} />
							</button>
						</div>
					)}
				</div>
			)}

			{!deleted && card.state === 'ready' && (
				<div className={cn('-mx-3.5 mt-2.5 flex divide-x divide-[color:color-mix(in_srgb,currentColor_18%,transparent)] border-t border-[color:color-mix(in_srgb,currentColor_18%,transparent)] rtl:divide-x-reverse')}>
					{!mine && (
						<button type="button" className={ACTION} disabled={busy} onClick={() => void act(() => openDm(body.user_id))}>
							<IconMessageSquare size={15} />
							{t('contacts.card_message')}
						</button>
					)}
					{canAddFriend ? (
						<button
							type="button"
							className={ACTION}
							disabled={busy}
							onClick={() => void act(async () => { await relationshipAction(body.user_id, 'request'); toast.success(t('contacts.card_request_sent')); })}
						>
							<IconUserPlus size={15} />
							{t('contacts.card_add_friend')}
						</button>
					) : (
						<button type="button" className={ACTION} onClick={() => setProfileOpen(true)}>
							<IconUser size={15} />
							{t('contacts.card_view_profile')}
						</button>
					)}
				</div>
			)}
			<div className={cn('mt-1.5 flex justify-end text-[11px] opacity-80', own && 'opacity-90')}>{bubble?.time}</div>
			{profileOpen && <UserProfileModal userId={body.user_id} open onOpenChange={setProfileOpen} />}
		</div>
	);
}

export default ContactMessage;
