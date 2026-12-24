import '../strings/register';
import { useState, type ReactNode } from 'react';
import { IconAtSign, IconPhone, IconUser } from '@cove-suite/icons';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Avatar } from '@/components/Avatar';
import { UserProfileModal } from '@/components/UserProfileModal';
import { useOpenDirectMessage } from '@/domains/channels/hooks/use-open-direct-message';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { getRelationState } from '@/domains/relationships/utils/relation-state';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { useCardUser } from '../hooks/use-card-user';
import { cardSubline, mailHref, parseContactBody, telHref } from '../utils/contact';

interface ContactMessageProps {
	msg: Message & { text?: string };
	/** The chat the card is in (kept for the same call shape as the other message bodies). */
	channel?: Channel;
}

const ACTION = 'flex min-h-10 flex-1 cursor-pointer items-center justify-center whitespace-nowrap px-2 py-1.5 text-[14px] font-medium text-link hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)] disabled:cursor-default disabled:opacity-60';

/**
 * The body of a `contact` message, drawn like a chat message: picture, name, one muted line (the other server, a
 * shared phone, or "Your card"), the time on the name row, phone and email lines (only on the sender's own card: the
 * server's `self` flag, never the body, says whose card it is) and a flat Message / View profile row. A deleted
 * account reads "Deleted account" with no lines and no actions.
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

	const subline = cardSubline({ deleted, remote, domain, ownDomain: me?.domain, mine, received: showDetails && !mine, phone: body.phone });
	const phoneInLine = subline?.kind === 'phone';

	return (
		<div className="flex w-[272px] max-w-full min-w-0 flex-col" data-testid="contact-bubble">
			<div className="flex items-center gap-3">
				{deleted ? (
					<span className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,currentColor_12%,transparent)] opacity-70" aria-hidden>
						<IconUser size={20} />
					</span>
				) : (
					<Avatar userId={body.user_id} avatarId={card.state === 'ready' ? card.avatarId : undefined} size={42} />
				)}
				<div className="min-w-0 flex-1">
					<div className="flex items-baseline gap-2">
						<p className={cn('min-w-0 flex-1 truncate text-[15px] font-medium leading-5', deleted && 'opacity-60')} dir="auto">
							{deleted ? t('contacts.deleted') : name}
						</p>
						<span className="shrink-0 text-[11px] leading-5 opacity-80">{bubble?.time}</span>
					</div>
					{subline && (
						<p className="truncate text-[13px] leading-5 opacity-70" dir={subline.kind === 'self' ? 'auto' : 'ltr'}>
							{subline.kind === 'self' ? t('contacts.your_card') : subline.value}
						</p>
					)}
				</div>
			</div>

			{showDetails && !deleted && ((body.phone && !phoneInLine) || body.email) && (
				<div className="mt-2 space-y-1 ps-[54px]">
					{body.phone && !phoneInLine && <DetailLine icon={<IconPhone size={14} />} href={telHref(body.phone)} value={body.phone} copyLabel={t('contacts.copy_phone')} onCopy={copy} />}
					{body.email && <DetailLine icon={<IconAtSign size={14} />} href={mailHref(body.email)} value={body.email} copyLabel={t('contacts.copy_email')} onCopy={copy} />}
				</div>
			)}

			{!deleted && card.state === 'ready' && !mine && (
				<div className="-mx-[var(--bubble-px,14px)] mt-2.5 -mb-[var(--bubble-py,10px)] flex divide-x divide-[color:color-mix(in_srgb,currentColor_16%,transparent)] border-t border-[color:color-mix(in_srgb,currentColor_16%,transparent)] rtl:divide-x-reverse">
					<button type="button" className={ACTION} disabled={busy} onClick={() => void act(() => openDm(body.user_id))}>
						{t('contacts.card_message')}
					</button>
					{canAddFriend ? (
						<button
							type="button"
							className={ACTION}
							disabled={busy}
							onClick={() => void act(async () => { await relationshipAction(body.user_id, 'request'); toast.success(t('contacts.card_request_sent')); })}
						>
							{t('contacts.card_add_friend')}
						</button>
					) : (
						<button type="button" className={ACTION} onClick={() => setProfileOpen(true)}>
							{t('contacts.card_view_profile')}
						</button>
					)}
				</div>
			)}
			{profileOpen && <UserProfileModal userId={body.user_id} open onOpenChange={setProfileOpen} />}
		</div>
	);
}

interface DetailLineProps {
	icon: ReactNode;
	href: string;
	value: string;
	copyLabel: string;
	onCopy: (value: string) => void;
}

/** A phone or email line: muted leading icon, the value in the link colour, and Copy on right-click. */
function DetailLine({ icon, href, value, copyLabel, onCopy }: DetailLineProps) {
	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<div className="flex items-center gap-2 text-[14px]">
					<span className="shrink-0 opacity-60">{icon}</span>
					<a href={href} className="min-w-0 truncate text-link no-underline contact-detail-link" dir="ltr">
						{value}
					</a>
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent>
				<ContextMenuItem onSelect={() => onCopy(value)}>{copyLabel}</ContextMenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
}

export default ContactMessage;
