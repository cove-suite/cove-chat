import '../strings/register';
import { useMemo, useState } from 'react';
import { IconCheck, IconClose, IconCopy, IconMessageSquare, IconPhone, IconWarning } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { IconNavigation } from '@/components/icons/cove-extra-icons';
import { OpenInMaps } from '@/domains/location/components/open-in-maps';
import { TileMap } from '@/domains/location/components/tile-map';
import { useMapsInfo } from '@/domains/location/hooks/use-maps-info';
import { formatCoords, LIVE_PREVIEW_ZOOM } from '@/domains/location/utils/location';
import { useOpenDirectMessage } from '@/domains/channels/hooks/use-open-direct-message';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { useVisibleInterval } from '@/lib/page-activity';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { apiOnMyWay } from '../api/sos.api';
import { useUserNames } from '../hooks/use-user-names';
import {
	effectiveStatus,
	hasPosition,
	isAlert,
	parseSosBody,
	telTarget,
	updatedAgoSeconds,
	type SosAlertState,
	type SosStatus,
} from '../utils/sos-core';
import { SosRequestCard } from './sos-request-card';

interface SosMessageProps {
	msg: Message & { text?: string };
	channel: Channel;
}

const clock = (iso: string | undefined, lang: string) => (iso ? new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');

/** "mina", "mina and ali" for the on-the-way line. */
function joinNames(list: string[], and: string): string {
	return list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} ${and} ${list[list.length - 1]}`;
}

/** Me first, so "You and 2 others" reads right. */
const meFirst = (ids: string[], me: string | undefined) => (me && ids.includes(me) ? [me, ...ids.filter((id) => id !== me)] : ids);

/**
 * The body of an `sos` message. A contact request in a direct chat is its own card (Not now, Agree). An alert shows
 * the sender's note, a live map with the last position, when it was updated and how exact it is, and for a receiver
 * "I'm on my way", Message, Open in maps and (only when the sender shared a phone) Call. It is red with a warning
 * icon and the word "needs help" while active, so colour is never the only signal. Once the sender is safe, cancelled
 * the SOS or it ran out, the card turns calm: grey map, no actions, and a plain sentence saying what happened.
 */
export function SosMessage({ msg, channel }: SosMessageProps) {
	const st = msg.sos_state;
	if (st && st.kind === 'contact_request') return <SosRequestCard msg={msg} channel={channel} />;
	if (!isAlert(st)) return <SosUnknown />;
	return <SosAlertCard msg={msg} channel={channel} state={st} />;
}

function SosUnknown() {
	const { t } = useTranslation();
	return <p className="px-3.5 py-2.5 text-sm opacity-80">{t('sos.card.invalid')}</p>;
}

function SosAlertCard({ msg, channel, state }: { msg: Message & { text?: string }; channel: Channel; state: SosAlertState }) {
	const { t, i18n } = useTranslation();
	const bubble = useBubble();
	useClaimBubble(bubble, 'bleed');
	const me = useAuthStore((s) => s.user?.id);
	const { mapsEnabled, attribution } = useMapsInfo();
	const openDm = useOpenDirectMessage();
	const body = useMemo(() => parseSosBody(msg.text), [msg.text]);
	const [now, setNow] = useState(() => new Date());
	const [busy, setBusy] = useState(false);
	const status: SosStatus = effectiveStatus(state, now);
	useVisibleInterval(() => setNow(new Date()), status === 'active' ? 15_000 : null);

	const own = msg.sender_id === me;
	const name = own ? t('sos.card.you') : channel.member_names?.[msg.sender_id] || t('chat.someone');
	const coming = state.on_my_way.filter((id) => id !== msg.sender_id);
	const resolved = useUserNames(coming.filter((id) => id !== me), channel.member_names);
	const nameOf = (id: string) => (id === me ? t('sos.card.you') : resolved[id] || t('chat.someone'));
	const iAmComing = !!me && state.on_my_way.includes(me);
	const active = status === 'active';
	const pos = hasPosition(state) ? state : null;
	const started = clock(state.started_at, i18n.language);
	const ended = clock(state.ended_at ?? state.expires_at, i18n.language);

	const ago = (() => {
		const s = updatedAgoSeconds(state, now);
		if (s === null) return '';
		if (s < 60) return t('sos.card.updated_seconds', { seconds: Math.max(5, Math.round(s / 5) * 5) });
		const m = Math.floor(s / 60);
		return m < 60 ? t('sos.card.updated_minutes', { minutes: m }) : t('sos.card.updated_hours', { hours: Math.floor(m / 60) });
	})();
	const accuracy = state.acc && state.acc > 0 ? t('sos.card.within', { meters: Math.max(5, Math.round(state.acc / 5) * 5) }) : '';

	const heading =
		status === 'active'
			? { icon: <IconWarning size={20} />, title: own ? t('sos.card.your_active') : t('sos.card.needs_help', { name }), sub: t('sos.card.started', { time: started }) }
			: status === 'safe'
				? { icon: <IconCheck size={20} />, title: own ? t('sos.card.you_safe') : t('sos.card.is_safe', { name }), sub: t('sos.card.from_to', { from: started, to: ended }) }
				: status === 'cancelled'
					? { icon: <IconClose size={20} />, title: own ? t('sos.card.you_cancelled') : t('sos.card.cancelled', { name }), sub: t('sos.card.by_mistake') }
					: { icon: <IconClose size={20} />, title: own ? t('sos.card.you_ended') : t('sos.card.ended', { name }), sub: t('sos.card.from_to', { from: started, to: ended }) };

	const comingLine = () => {
		const ordered = meFirst(coming, me);
		if (ordered.length === 1) return ordered[0] === me ? t('sos.card.you_on_way') : t('sos.card.is_coming', { names: nameOf(ordered[0]) });
		if (ordered.length === 2) return t('sos.card.are_coming', { names: joinNames(ordered.map(nameOf), t('sos.and')) });
		return t('sos.card.coming_others', { name: nameOf(ordered[0]), count: ordered.length - 1 });
	};

	const dial = telTarget(body?.phone);
	const onMyWay = async () => {
		setBusy(true);
		try {
			await apiOnMyWay(state.id);
		} catch (e) {
			toast.error(e instanceof Error && e.message ? e.message : t('sos.card.failed'));
		} finally {
			setBusy(false);
		}
	};

	return (
		<div
			className={cn(
				'flex w-full min-w-0 flex-col overflow-hidden border-s-4 bg-card text-card-foreground',
				active ? 'border-destructive' : 'border-border',
			)}
			data-testid="sos-card"
			data-status={status}
			role="group"
			aria-label={heading.title}
		>
			<div className={cn('flex items-center gap-2.5 px-3.5 py-2.5', active ? 'bg-destructive/10 text-destructive' : 'text-muted-foreground')}>
				<span className="shrink-0">{heading.icon}</span>
				<div className="min-w-0">
					<p className={cn('truncate text-[15px] font-bold leading-5', !active && 'text-foreground')} dir="auto">
						{heading.title}
					</p>
					<p className="text-[12px] leading-4 text-muted-foreground">
						{active ? t('sos.card.label') : t('sos.card.label_over')} · {heading.sub}
					</p>
				</div>
			</div>

			{body?.note && active && (
				<p className="px-3.5 pb-2 pt-2 text-[14px] leading-5" dir="auto">
					{body.note}
				</p>
			)}

			{pos && mapsEnabled && (
				<TileMap
					center={{ lat: pos.lat, lng: pos.lng }}
					zoom={LIVE_PREVIEW_ZOOM}
					sharedPlace
					markers={[{ lat: pos.lat, lng: pos.lng, kind: active ? 'dot' : 'ghost', accuracy: active ? state.acc : undefined }]}
					attribution={attribution}
					grey={!active}
					className="block h-40 w-full"
					aria-label={t('sos.card.map')}
				/>
			)}
			{pos && !mapsEnabled && (
				<p className="px-3.5 py-1 font-mono text-[12px]" dir="ltr">
					{formatCoords(pos.lat, pos.lng)}
				</p>
			)}
			{!pos && active && <p className="px-3.5 py-2 text-[13px] text-muted-foreground">{t('sos.card.no_location')}</p>}

			<div className="flex flex-col gap-2 px-3.5 pb-2.5 pt-2">
				{pos && active && (
					<p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
						<IconNavigation size={13} className="shrink-0" />
						{[ago, accuracy].filter(Boolean).join(' · ')}
					</p>
				)}
				{!active && pos && <p className="text-[12.5px] text-muted-foreground">{status === 'cancelled' ? t('sos.card.no_location_shared') : t('sos.card.sharing_stopped')}</p>}
				{status === 'cancelled' && !pos && <p className="text-[12.5px] text-muted-foreground">{t('sos.card.no_location_shared')}</p>}
				{status === 'ended' && !pos && <p className="text-[12.5px] text-muted-foreground">{t('sos.card.sharing_stopped')}</p>}

				{active && dial && body?.phone && (
					<div className="flex items-center justify-between gap-2">
						<span className="flex min-w-0 items-center gap-1.5 text-[14px]" dir="ltr">
							<IconPhone size={15} className="shrink-0 text-muted-foreground" />
							<span className="truncate">{body.phone}</span>
						</span>
						<div className="flex shrink-0 gap-1.5">
							<Button
								variant="outline"
								size="sm"
								onClick={() => void navigator.clipboard?.writeText(body.phone ?? '').then(() => toast.success(t('sos.card.copied')))}
							>
								<IconCopy size={14} />
								{t('sos.card.copy')}
							</Button>
							<Button variant="outline" size="sm" asChild>
								<a href={dial}>
									<IconPhone size={14} />
									{t('sos.card.call')}
								</a>
							</Button>
						</div>
					</div>
				)}

				{active && !own && (
					<>
						<Button
							variant="destructive"
							size="lg"
							className="w-full font-bold"
							disabled={busy || iAmComing}
							onClick={() => void onMyWay()}
						>
							<IconNavigation size={16} />
							{iAmComing ? t('sos.card.you_coming') : t('sos.card.on_my_way')}
						</Button>
						<div className="grid grid-cols-2 gap-2">
							<Button variant="outline" onClick={() => void openDm(msg.sender_id).catch(() => toast.error(t('sos.card.failed')))}>
								<IconMessageSquare size={15} />
								{t('sos.card.message')}
							</Button>
							{pos ? (
								<OpenInMaps lat={pos.lat} lng={pos.lng} className="h-10 justify-center rounded-md border border-input px-3 text-sm font-medium text-foreground no-underline hover:bg-accent hover:no-underline" />
							) : (
								<span />
							)}
						</div>
					</>
				)}
				{active && own && pos && <OpenInMaps lat={pos.lat} lng={pos.lng} />}

				{coming.length > 0 && (
					<p className="flex items-center gap-1.5 text-[13px] text-muted-foreground" data-testid="sos-coming">
						<IconNavigation size={13} className="shrink-0" />
						{comingLine()}
					</p>
				)}
				<span className="self-end text-[11px] text-muted-foreground">{bubble?.time}</span>
			</div>
		</div>
	);
}

export default SosMessage;
