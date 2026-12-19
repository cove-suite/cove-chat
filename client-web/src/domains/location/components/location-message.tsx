import '../strings/register';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { IconMapPin, IconNavigation } from '@/components/icons/cove-extra-icons';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { useVisibleInterval } from '@/lib/page-activity';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import { isWails } from '@/utils/wails';
import type { Channel, Message } from '@/types/api';
import { useMapsInfo } from '../hooks/use-maps-info';
import { stopRemoteShare, useLiveShares } from '../store/live-shares';
import { timeLeftText } from '@/domains/sos/utils/sos-core';
import { formatCoords, liveView, LIVE_PREVIEW_ZOOM, minutesLeft, parseLocationBody, PLACE_PREVIEW_ZOOM, secondsAgo } from '../utils/location';
import { OpenInMaps } from './open-in-maps';
import { TileMap, type MapMarker } from './tile-map';

interface LocationMessageProps {
	msg: Message & { text?: string };
	channel: Channel;
}

/**
 * The body of a `location` message. A place shows a map with a pin, its name and address and an "Open in maps"
 * menu. A live location shows a moving dot, the time left and when it was last updated; the sender also gets
 * "Stop sharing". An ended share is greyed and says where and when it was last seen. With maps turned off on the
 * server the map is replaced by the coordinates (the menu still opens them in other apps).
 */
export function LocationMessage({ msg, channel }: LocationMessageProps) {
	const { t, i18n } = useTranslation();
	const bubble = useBubble();
	useClaimBubble(bubble, 'bleed');
	const { mapsEnabled, attribution } = useMapsInfo();
	const myId = useAuthStore((s) => s.user?.id);
	const body = useMemo(() => parseLocationBody(msg.text), [msg.text]);
	const [now, setNow] = useState(() => new Date());
	const running = !!body?.live;
	useVisibleInterval(() => setNow(new Date()), running ? 15_000 : null);
	const sharingHere = useLiveShares((s) => !!s.shares[msg.id]);

	const own = msg.sender_id === myId;
	if (!body) {
		return <p className="px-3.5 py-2.5 text-sm opacity-80">{t('location.invalid')}</p>;
	}

	const view = liveView(body, msg.live_state, msg.sent_at, now);
	const pos = view.kind === 'place' ? body : view;
	const marker: MapMarker =
		view.kind === 'place'
			? { lat: body.lat, lng: body.lng, kind: 'pin' }
			: view.kind === 'live'
				? { lat: view.lat, lng: view.lng, kind: 'dot', accuracy: view.acc }
				: { lat: view.lat, lng: view.lng, kind: 'ghost' };

	const clock = (d: Date) => new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(d);
	const left = (until: Date) => {
		const m = minutesLeft(until, now);
		// Same rules as the SOS bar: zero parts are dropped and numbers use the language's own digits.
		const parts = timeLeftText(m, i18n.language);
		return t(`location.${parts.key}`, parts.values);
	};
	const ago = (at: Date) => {
		const s = secondsAgo(at, now);
		if (s < 60) return t('location.updated_now');
		const m = Math.floor(s / 60);
		return m < 60 ? t('location.updated_minutes', { minutes: m }) : t('location.updated_hours', { hours: Math.floor(m / 60) });
	};

	const openMenu = <OpenInMaps lat={pos.lat} lng={pos.lng} name={body.name} />;

	const title =
		view.kind === 'place' ? (
			// With maps off there is no picture, so a pin icon stands in for the map above the name.
			!mapsEnabled ? (
				<p className="flex items-center gap-1.5 text-[15px] font-semibold leading-5" dir="auto">
					<IconMapPin size={16} className="shrink-0" />
					{body.name ?? t('location.label')}
				</p>
			) : (
				body.name && (
					<p className="text-[15px] font-semibold leading-5" dir="auto">
						{body.name}
					</p>
				)
			)
		) : (
			<p className="flex items-center gap-1.5 text-[15px] font-semibold leading-5">
				<IconNavigation size={15} className="shrink-0" />
				{view.kind === 'ended' ? t('location.ended') : t('location.live_label')}
			</p>
		);

	const subtitle =
		view.kind === 'place' ? (
			body.address && (
				<p className="text-[13px] leading-5 opacity-75" dir="auto">
					{body.address}
				</p>
			)
		) : view.kind === 'live' ? (
			<p className="text-[13px] leading-5 opacity-80">
				{left(view.until)} · {ago(view.updatedAt)}
			</p>
		) : (
			<p className="text-[13px] leading-5 opacity-80">{t('location.last_seen', { time: clock(view.lastSeen) })}</p>
		);

	return (
		<div className="flex w-full min-w-0 flex-col overflow-hidden" data-testid="location-bubble">
			{mapsEnabled ? (
				<TileMap
					center={{ lat: pos.lat, lng: pos.lng }}
					zoom={view.kind === 'place' ? PLACE_PREVIEW_ZOOM : LIVE_PREVIEW_ZOOM}
					sharedPlace
					markers={[marker]}
					attribution={attribution}
					grey={view.kind === 'ended'}
					className={cn('block h-28 w-full', bubble?.hasHeader && 'mt-1')}
					aria-label={body.name ?? t('location.map')}
				/>
			) : null}
			<div className={cn('flex flex-col gap-0.5 px-3.5 pb-2.5', mapsEnabled ? 'pt-2' : 'pt-3', view.kind === 'ended' && 'opacity-80')}>
				{title}
				{subtitle}
				{!mapsEnabled && (
					<p className="font-mono text-[12px] leading-5 opacity-75" dir="ltr">
						{formatCoords(pos.lat, pos.lng)}
					</p>
				)}
				<div className="mt-1 flex items-center justify-between gap-3">
					<div className="flex min-w-0 items-center gap-3">
						{view.kind === 'live' && own ? (
							<button
								type="button"
								className="cursor-pointer rounded-lg border border-destructive px-3 py-1 text-[13px] font-semibold text-destructive hover:bg-destructive/10"
								onClick={() => stopRemoteShare(channel.id, msg.id)}
							>
								{t('location.stop')}
							</button>
						) : (
							openMenu
						)}
					</div>
					<span className="flex shrink-0 items-center gap-1 text-[11px] opacity-80">{bubble?.time}</span>
				</div>
				{view.kind === 'live' && own && sharingHere && <p className="pt-1 text-[12px] opacity-75">{t(isWails() ? 'location.keep_open_app' : 'location.keep_open')}</p>}
			</div>
		</div>
	);
}

export default LocationMessage;
