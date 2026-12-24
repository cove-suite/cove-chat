import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconDownload, IconImage, IconLoader, IconPause, IconPlay } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { loadFileBytes, saveFileBytes } from '@/domains/files/utils/file-bytes';
import { GifImage } from '@/domains/gifs/components/gif-image';
import { MAX_AUTO_OPEN_BYTES } from '@/domains/gifs/utils/animated';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { formatBytes, formatDuration } from '@/domains/uploads/utils/upload-format';
import { useVoicePlayer } from '@/hooks/useVoicePlayer';
import { animate } from '@/lib/motion/animate';
import { cn } from '@/lib/utils';
import { voicePlayer } from '@/lib/voicePlayer';
import type { Channel, Message } from '@/types/api';
import { logger } from '@/utils/logger';

import { land } from '../fly';
import { useMedia, useSeen } from '../hooks';
import { retryItem } from '../send';
import { useOutbox, type OutItem } from '../store/outbox.store';
import { fileBody, isMediaBody, isMediaType, type FileBody } from '../utils/group';
import { albumLayout, boxRadius, type Box } from '../utils/layout';
import { AlbumViewer } from './album-viewer';
import { ProgressRing } from './progress-ring';
import { TypeSquare } from './type-square';

/** The width the layout is worked out at; the grid scales with its bubble. */
const WIDTH = 334;

export interface AlbumBodyProps {
	msg: Message & { text?: string };
	/** The loaded parts of the group, when there is more than the one message. */
	parts?: (Message & { text?: string })[];
	/** The files of this message that are still on their way. */
	batchId?: string;
	channel: Channel;
	/** Draws the caption the way message text is drawn (mentions, formatting, emoji). */
	renderCaption: (text: string) => ReactNode;
	onForward?: (msg: Message & { text?: string }) => void;
	/** Whether the user may delete one file from the viewer. */
	canDelete: boolean;
}

/** One file of the message, sent or on its way. */
interface Tile {
	key: number;
	name: string;
	size: number;
	mime: string;
	media: boolean;
	ratio?: number;
	body: FileBody | null;
	message?: Message & { text?: string };
	out?: OutItem;
}

export function AlbumBody({ msg, parts, batchId, channel, renderCaption, onForward, canDelete }: AlbumBodyProps) {
	const bubble = useBubble();
	const batch = useOutbox((s) => (batchId ? s.batches.find((b) => b.id === batchId) : undefined));
	const [viewing, setViewing] = useState<number | null>(null);

	const { tiles, caption } = useMemo(() => {
		const sent = (parts ?? (msg.id.startsWith('out-') ? [] : [msg])).map((m): Tile => {
			const body = fileBody(m.text);
			return {
				key: m.group_pos ?? 0,
				name: body?.name ?? '',
				size: body?.size ?? 0,
				mime: body?.mime ?? '',
				media: !!body && isMediaBody(body),
				ratio: body?.width && body.height ? body.width / body.height : undefined,
				body,
				message: m,
			};
		});
		const arrived = new Set(sent.map((tile) => tile.body?.file_id));
		const pending = (batch?.items ?? [])
			.filter((it) => !it.fileId || !arrived.has(it.fileId))
			.map((it): Tile => ({
				key: batch?.groupId ? it.pos : 0,
				name: it.file.name,
				size: it.file.size,
				mime: it.file.type,
				media: !it.asDocument && isMediaType(it.file.type),
				ratio: it.width && it.height ? it.width / it.height : undefined,
				body: null,
				out: it,
			}));
		const all = [...sent, ...pending].sort((a, b) => a.key - b.key);
		return { tiles: all, caption: sent.find((tile) => tile.body?.caption)?.body?.caption ?? batch?.caption };
	}, [msg, parts, batch]);

	const grid = tiles.length > 0 && tiles.every((tile) => tile.media);
	useClaimBubble(bubble, grid ? 'bleed' : 'inline');

	const shown = tiles.filter((tile) => tile.message);
	const open = (tile: Tile) => {
		if (tile.message) setViewing(shown.indexOf(tile));
	};

	const time = bubble && <span className="ms-auto flex shrink-0 select-none items-center gap-1 text-[11px] leading-4">{bubble.inlineTime}</span>;
	const captionLine = caption && (
		<div className={cn('flex items-end gap-2.5 text-[15px] leading-[21px]', grid && 'px-[9px] pb-1 pt-[7px]')}>
			<div dir="auto" className={cn('min-w-0 flex-1 whitespace-pre-wrap break-words', bubble && 'select-text')}>{renderCaption(caption)}</div>
			{time}
		</div>
	);

	if (tiles.length === 0) return null;

	return (
		<>
			{grid ? (
				<div className={cn(bubble ? 'p-[3px]' : 'mt-1 max-w-[340px]')} data-testid="album-grid">
					<Grid tiles={tiles} hasHeader={bubble?.hasHeader ?? false} captioned={!!caption} time={!caption && bubble ? bubble.time : null} batchId={batchId} onOpen={open} />
					{captionLine}
				</div>
			) : (
				<div className={cn('flex w-[268px] max-w-full flex-col gap-2.5', !bubble && 'mt-1 w-[300px]')} data-testid="album-rows">
					{tiles.map((tile) => (
						<Row key={tile.key} tile={tile} channelId={channel.id} batchId={batchId} />
					))}
					{captionLine || (bubble && <div className="-mt-1.5 flex">{time}</div>)}
				</div>
			)}
			{viewing !== null && shown.length > 0 && (
				<AlbumViewer
					messages={shown.map((tile) => tile.message!)}
					index={Math.min(viewing, shown.length - 1)}
					onIndex={setViewing}
					onClose={() => setViewing(null)}
					onForward={onForward}
					canDelete={canDelete}
				/>
			)}
		</>
	);
}

interface GridProps {
	tiles: Tile[];
	hasHeader: boolean;
	captioned: boolean;
	time: ReactNode;
	batchId?: string;
	onOpen: (tile: Tile) => void;
}

function Grid({ tiles, hasHeader, captioned, time, batchId, onOpen }: GridProps) {
	const { boxes, height } = albumLayout(WIDTH, tiles.map((tile) => tile.ratio));
	const ref = useRef<HTMLDivElement>(null);

	// When a file goes, the others glide to their new places.
	const before = useRef(new Map<string, { x: number; y: number; w: number; h: number }>());
	const count = tiles.length;
	const countBefore = useRef(count);
	useLayoutEffect(() => {
		const moved = count < countBefore.current;
		countBefore.current = count;
		const now = new Map<string, { x: number; y: number; w: number; h: number }>();
		ref.current?.querySelectorAll<HTMLElement>('[data-tile]').forEach((el) => {
			const key = el.dataset.tile!;
			const at = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
			now.set(key, at);
			const was = before.current.get(key);
			if (moved && was && at.w && at.h) {
				animate(el, [{ transformOrigin: '0 0', transform: `translate(${was.x - at.x}px, ${was.y - at.y}px) scale(${was.w / at.w}, ${was.h / at.h})` }, { transformOrigin: '0 0', transform: 'none' }]);
			}
		});
		before.current = now;
	});

	const outer = 12;
	return (
		<div ref={ref} dir="ltr" className={cn('relative w-full rtl:-scale-x-100', hasHeader && 'mt-1')} style={{ aspectRatio: `${WIDTH} / ${height}` }}>
			{tiles.map((tile, i) => (
				<MediaTile
					key={tile.key}
					tile={tile}
					box={boxes[i]}
					height={height}
					// Under a caption the bottom corners are inner ones.
					radius={boxRadius(boxes[i], WIDTH, captioned ? height + 9 : height, outer)}
					batchId={batchId}
					onOpen={() => onOpen(tile)}
					time={i === tiles.length - 1 ? time : null}
				/>
			))}
		</div>
	);
}

function MediaTile({ tile, box, height, radius, batchId, onOpen, time }: { tile: Tile; box: Box; height: number; radius: string; batchId?: string; onOpen: () => void; time: ReactNode }) {
	const { t } = useTranslation();
	const ref = useRef<HTMLDivElement>(null);
	// Pictures that came together load by themselves once they are on screen: nobody taps ten blurred ones.
	const loads = !!tile.message?.group_id && tile.mime.startsWith('image/') && tile.size <= MAX_AUTO_OPEN_BYTES;
	const media = useMedia(tile.message, tile.body, useSeen(ref, loads));
	const local = tile.out?.url;
	const full = media.full ?? local ?? null;
	const video = tile.mime.startsWith('video/');
	const gif = !!tile.body?.gif || tile.mime === 'image/gif';
	const itemId = tile.out?.id;
	useLayoutEffect(() => {
		if (itemId && ref.current) land(itemId, ref.current);
	}, [itemId]);

	// The item outlives its upload for a moment, so that its ring can leave.
	const out = tile.out;
	const [last, setLast] = useState(out);
	if (out && out !== last) setLast(out);

	return (
		<div
			ref={ref}
			data-tile={tile.key}
			className="absolute overflow-hidden bg-secondary"
			style={{ left: `${(box.x / WIDTH) * 100}%`, top: `${(box.y / height) * 100}%`, width: `${(box.w / WIDTH) * 100}%`, height: `${(box.h / height) * 100}%`, borderRadius: radius }}
		>
			{/* The grid is mirrored as a whole in right-to-left, so what is inside each tile is mirrored back. */}
			<div className="absolute inset-0 rtl:-scale-x-100">
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onOpen();
					}}
					aria-label={t(video ? 'albums.play' : 'albums.open', { name: tile.name })}
					className="absolute inset-0 block cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
				>
					{full ? (
						video ? (
							<video src={`${full}#t=0.1`} preload="metadata" muted playsInline className="pointer-events-none h-full w-full object-cover" />
						) : gif ? (
							<span className="pointer-events-none block h-full w-full [&_*]:!h-full [&_*]:!w-full [&_img]:object-cover">
								<GifImage src={full} alt="" />
							</span>
						) : (
							<img src={full} alt="" draggable={false} className="h-full w-full object-cover" />
						)
					) : media.thumb ? (
						<img src={media.thumb} alt="" draggable={false} className="h-full w-full scale-110 object-cover blur-xl" />
					) : (
						<span className="flex h-full w-full items-center justify-center text-muted-foreground">
							<IconImage size={28} />
						</span>
					)}
					{video && !(tile.out && tile.out.status !== 'sent') && (
						<span className="pointer-events-none absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-overlay/60 text-overlay-foreground">
							<IconPlay size={18} fill="currentColor" />
						</span>
					)}
				</button>
				{video && !!tile.body?.duration && (
					<span className="pointer-events-none absolute start-1.5 top-1.5 rounded-lg bg-overlay/60 px-1.5 text-[11px] leading-4 tabular-nums text-overlay-foreground">
						<bdi dir="ltr">{formatDuration(tile.body.duration)}</bdi>
					</span>
				)}
				{last && batchId && (
					<ProgressRing itemId={last.id} name={tile.name} failed={out?.status === 'failed'} busy={out?.status === 'uploading'} onRetry={() => void retryItem(batchId, last.id)} />
				)}
				{time && (
					<span className="pointer-events-none absolute bottom-1.5 end-1.5 flex items-center gap-1 rounded-full bg-overlay/60 px-[7px] py-px text-[11px] leading-4 text-overlay-foreground">{time}</span>
				)}
			</div>
		</div>
	);
}

function Row({ tile, channelId, batchId }: { tile: Tile; channelId: string; batchId?: string }) {
	const { t } = useTranslation();
	const [busy, setBusy] = useState(false);
	const player = useVoicePlayer();
	const body = tile.body;
	const audio = !!body && body.mime.startsWith('audio/');
	const playing = audio && player.track?.fileId === body.file_id && player.isPlaying;
	const itemId = tile.out?.id;
	const ref = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (itemId && ref.current) land(itemId, ref.current);
	}, [itemId]);
	const [last, setLast] = useState(tile.out);
	if (tile.out && tile.out !== last) setLast(tile.out);

	const act = async () => {
		if (!body || busy) return;
		if (audio) {
			if (player.track?.fileId === body.file_id) voicePlayer.togglePlay();
			else void voicePlayer.play({ fileId: body.file_id, channelId, mime: body.mime, nonce: body.nonce, waveform: null, label: body.title || body.name });
			return;
		}
		setBusy(true);
		try {
			await saveFileBytes(body.name, body, await loadFileBytes(channelId, body, false));
		} catch (err) {
			logger.error('Download error', { error: String(err) });
		} finally {
			setBusy(false);
		}
	};

	return (
		<div ref={ref} className="relative">
			<button
				type="button"
				data-no-swipe
				disabled={!body}
				onClick={(e) => {
					e.stopPropagation();
					void act();
				}}
				aria-label={body ? t(audio ? 'albums.play' : 'albums.download', { name: tile.name }) : tile.name}
				className="flex w-full min-w-0 items-center gap-3 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:cursor-pointer"
			>
				<TypeSquare name={tile.name} mime={tile.mime}>
					{busy ? <IconLoader size={18} className="animate-spin" /> : audio ? playing ? <IconPause size={18} /> : <IconPlay size={18} /> : undefined}
				</TypeSquare>
				<span className="min-w-0 flex-1">
					<bdi dir="auto" className="block truncate text-sm font-semibold leading-5">{tile.name}</bdi>
					<span className="block text-xs leading-[17px] opacity-70">
						<bdi dir="ltr">{formatBytes(tile.size)}</bdi>
					</span>
				</span>
				{body && !audio && <IconDownload size={16} className="shrink-0 opacity-50" aria-hidden />}
			</button>
			{last && batchId && (
				<span className="absolute start-0 top-0 h-10 w-10">
					<ProgressRing small itemId={last.id} name={tile.name} failed={tile.out?.status === 'failed'} busy={tile.out?.status === 'uploading'} onRetry={() => void retryItem(batchId, last.id)} />
				</span>
			)}
		</div>
	);
}
