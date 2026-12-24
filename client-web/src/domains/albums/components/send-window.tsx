import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { IconClose, IconEdit, IconSmile } from '@cove-suite/icons';
import { Button, IconButton, Popover, PopoverContent, PopoverTrigger, Switch } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import EmojiPicker from '@/components/EmojiPicker';
import { FormatBar } from '@/components/format-toolbar-lazy';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { RichInput, type ComposerInputHandle } from '@/domains/emoji/components/rich-input';
import { insertAtSelection } from '@/domains/emoji/utils/insert-text';
import { formatBytes } from '@/domains/uploads/utils/upload-format';
import { animate } from '@/lib/motion/animate';
import type { Channel } from '@/types/api';

import { fromDrop, takeOff } from '../fly';
import { sendPicked } from '../send';
import { newId, useOutbox, type Picked } from '../store/outbox.store';
import { isMediaType } from '../utils/group';
import { countLabel, type Kind } from '../utils/label';
import { albumLayout, boxRadius } from '../utils/layout';
import { isMediaFile } from '../utils/plan';
import { TypeSquare } from './type-square';

// The photo editor loads when somebody opens it.
const ImageEditor = lazy(() => import('@/components/ImageEditor').then((m) => ({ default: m.ImageEditor })));

/** The width of the preview inside the window. */
const WIDTH = 370;
const ONE_KEY = 'cove.send_as_one';
const NONE: Picked[] = [];

const readOne = () => {
	try {
		return localStorage.getItem(ONE_KEY) !== '0';
	} catch {
		return true;
	}
};

const kindOf = (p: Picked): Kind => (!isMediaFile(p) ? 'file' : p.file.type.startsWith('video/') ? 'video' : 'photo');

export interface SendWindowProps {
	channel: Channel;
	replyToId?: string;
	onSent: () => void;
	/** The server can send several files as one message. */
	canGroup: boolean;
	maxMB: number;
	/** Slow mode: nothing can be sent yet. */
	waiting: boolean;
}

/** What is about to be sent: the files as they will look, the caption and how to send them. */
export function SendWindow({ channel, replyToId, onSent, canGroup, maxMB, waiting }: SendWindowProps) {
	const { t } = useTranslation();
	const current = useOutbox((s) => s.picked[channel.id] ?? NONE);
	const setPicked = useOutbox((s) => s.setPicked);
	// What was last shown stays while the window closes.
	const [all, setAll] = useState(current);
	if (current.length && current !== all) setAll(current);
	const limit = maxMB * 1024 * 1024;
	const picked = useMemo(() => all.filter((p) => p.file.size <= limit), [all, limit]);
	const left = all.filter((p) => p.file.size > limit);
	const [asOne, setAsOne] = useState(readOne);
	const [caption, setCaption] = useState('');
	const [editing, setEditing] = useState<Picked | null>(null);
	const [emojiOpen, setEmojiOpen] = useState(false);
	const input = useRef<ComposerInputHandle>(null);
	const body = useRef<HTMLDivElement>(null);

	const open = current.length > 0;
	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) setCaption('');
	}

	const media = picked.length > 0 && picked.every(isMediaFile);
	const pictures = picked.length > 0 && picked.every((p) => isMediaType(p.file.type));
	const asFiles = pictures && picked.every((p) => p.asDocument);
	const what = countLabel(asFiles ? picked.map((p): Kind => (p.file.type.startsWith('video/') ? 'video' : 'photo')) : picked.map(kindOf), picked.length);
	const title = t(asFiles ? 'albums.send_title_files' : 'albums.send_title', { what });
	const oneMessage = asOne && canGroup;

	const close = () => setPicked(channel.id, []);
	const remove = (id: string) => setPicked(channel.id, all.filter((p) => p.id !== id));
	const move = (id: string, to: number) => {
		const list = [...picked];
		const at = list.findIndex((p) => p.id === id);
		if (at < 0 || to < 0 || to >= list.length || to === at) return;
		const [item] = list.splice(at, 1);
		list.splice(to, 0, item);
		setPicked(channel.id, [...list, ...left]);
	};
	const send = () => {
		if (!picked.length || waiting || !open) return;
		body.current?.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => takeOff(el.dataset.pick!, el));
		sendPicked({ channel, picked, asOne: oneMessage, caption, replyToId });
		close();
		onSent();
		const feed = document.querySelector<HTMLElement>('#messages-feed');
		if (feed) feed.scrollTop = 0;
	};

	const addEmoji = (text: string) => {
		const next = insertAtSelection(caption, input.current?.selectionStart, input.current?.selectionEnd, text);
		setCaption(next.text);
		setEmojiOpen(false);
		requestAnimationFrame(() => {
			input.current?.focus();
			input.current?.setSelectionRange(next.caret, next.caret);
		});
	};

	return (
		<>
			<Dialog open={open && !editing} onOpenChange={(o) => !o && !editing && close()}>
				<DialogContent
					data-upload-zone=""
					data-testid="send-window"
					className="w-[412px] max-w-[calc(100vw-1rem)] gap-0 rounded-[14px] border-border bg-card p-0"
					closeClassName="hidden"
					onOpenAutoFocus={(e) => {
						e.preventDefault();
						input.current?.focus();
					}}
					// Escape from the format bar or from a list opened over the window is not for the window.
					onEscapeKeyDown={(e) => {
						const from = e.target as Element;
						if (from !== document.body && (from.closest('[role="toolbar"]') || !from.closest('[data-testid="send-window"]'))) e.preventDefault();
					}}
					onDragOver={(e) => e.preventDefault()}
					onDrop={(e) => {
						e.preventDefault();
						useOutbox.getState().pick(channel.id, Array.from(e.dataTransfer.files), asFiles);
					}}
					onKeyDown={(e) => {
						// Keys from a list opened over the window bubble here through React without being inside it.
						if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
						if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
						if ((e.target as Element).closest('button')) return;
						e.preventDefault();
						send();
					}}
				>
					<div className="flex max-h-[85dvh] flex-col gap-3.5 px-5 py-[18px]">
						<DialogTitle className="text-[17px] font-semibold leading-6">{title}</DialogTitle>
						<DialogDescription className="sr-only">{t('albums.move_hint')}</DialogDescription>
						<div ref={body} className="min-h-0 overflow-y-auto">
							{left.length > 0 && (
								<p role="alert" className="mb-2 break-words text-sm leading-5 text-destructive">
									{t('albums.too_large', { size: maxMB, names: left.map((p) => p.file.name).join(', ') })}
								</p>
							)}
							{media ? (
								<Grids picked={picked} joined={oneMessage} onRemove={remove} onMove={move} onEdit={setEditing} />
							) : (
								<ul className="flex flex-col gap-3">
									{picked.map((p, i) => (
										<FileRow key={p.id} item={p} index={i} onRemove={remove} />
									))}
								</ul>
							)}
						</div>
						{canGroup && picked.length > 1 && (
							<label className="flex cursor-pointer items-center gap-3">
								<span className="flex-1 text-sm font-semibold leading-5">{t('albums.one_message')}</span>
								<Switch
									checked={asOne}
									onCheckedChange={(on) => {
										setAsOne(on);
										try {
											localStorage.setItem(ONE_KEY, on ? '1' : '0');
										} catch {
											// Not remembered when storage is off.
										}
									}}
								/>
							</label>
						)}
						<div className="relative">
							<FormatBar inputRef={input} value={caption} onChange={setCaption} />
							<div className="flex min-h-[38px] items-end rounded-lg border border-field bg-background pe-1 ps-3 focus-within:border-input">
								<RichInput
									ref={input}
									className="max-h-[110px] min-h-[36px] min-w-0 flex-1 overflow-y-auto bg-transparent py-[7px] text-sm leading-[22px] text-foreground"
									placeholder={t('albums.caption')}
									aria-label={t('albums.caption')}
									value={caption}
									onValueChange={(value) => setCaption(value)}
									onKeyDown={(e) => {
										if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
										e.preventDefault();
										send();
									}}
								/>
								<Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
									<PopoverTrigger asChild>
										<IconButton label={t('composer.add_emoji')} className="mb-[3px] h-8 w-8 shrink-0">
											<IconSmile size={20} />
										</IconButton>
									</PopoverTrigger>
									<PopoverContent side="top" align="end" collisionPadding={8} className="w-[min(22rem,calc(100vw-1rem))] border-0 bg-transparent p-0 shadow-none">
										<EmojiPicker onSelect={(e) => addEmoji(e.native)} onClickOutside={() => setEmojiOpen(false)} />
									</PopoverContent>
								</Popover>
							</div>
						</div>
						<div className="flex justify-end gap-2">
							<Button type="button" variant="outline" onClick={close}>
								{t('albums.cancel')}
							</Button>
							<Button type="button" onClick={send} disabled={!picked.length || waiting}>
								{t('albums.send')}
							</Button>
						</div>
					</div>
				</DialogContent>
			</Dialog>
			{editing && (
				<Suspense fallback={null}>
					<ImageEditor
						open
						onOpenChange={(o) => !o && setEditing(null)}
						file={editing.file}
						aspectRatio={null}
						circularCrop={false}
						maxSizeMB={maxMB}
						onSave={(blob, mime) => {
							const ext = mime.split('/')[1]?.split('+')[0];
							const name = mime === editing.file.type ? editing.file.name : `${editing.file.name.replace(/\.[^.]*$/, '')}.${ext}`;
							setPicked(
								channel.id,
								all.map((p) => (p.id === editing.id ? { ...p, id: newId(), file: new File([blob], name, { type: mime }) } : p)),
							);
						}}
					/>
				</Suspense>
			)}
		</>
	);
}

function useUrl(file: File, on: boolean) {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!on) return;
		const made = URL.createObjectURL(file);
		// The URL's lifetime must be tied to this effect so it is revoked on cleanup.
		// eslint-disable-next-line react-hooks/set-state-in-effect
		setUrl(made);
		return () => URL.revokeObjectURL(made);
	}, [file, on]);
	return url;
}

/** The shape of a picture or video, once the element showing it knows. */
const shapes = new WeakMap<File, number>();

interface GridsProps {
	picked: Picked[];
	/** One message: a tight grid. Otherwise each is shown on its own corners with more room. */
	joined: boolean;
	onRemove: (id: string) => void;
	onMove: (id: string, to: number) => void;
	onEdit: (p: Picked) => void;
}

/** The pictures as they will look: one grid for each message of ten. */
function Grids(props: GridsProps) {
	const chunks: Picked[][] = [];
	for (let i = 0; i < props.picked.length; i += 10) chunks.push(props.picked.slice(i, i + 10));
	return (
		<div className="flex flex-col gap-3">
			{chunks.map((chunk, i) => (
				<PickGrid key={i} {...props} chunk={chunk} offset={i * 10} />
			))}
		</div>
	);
}

function PickGrid({ chunk, offset, joined, onRemove, onMove, onEdit }: GridsProps & { chunk: Picked[]; offset: number }) {
	const [, loaded] = useState(0);
	const gap = joined ? 3 : 12;
	const { boxes, height } = albumLayout(
		WIDTH,
		chunk.map((p) => shapes.get(p.file)),
		gap,
	);
	const ref = useRef<HTMLDivElement>(null);
	const before = useRef(new Map<string, { x: number; y: number; w: number; h: number }>());

	// Tiles glide to their new places and sizes: on a new order, a removal, or the switch.
	useLayoutEffect(() => {
		ref.current?.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
			const id = el.dataset.pick!;
			const at = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
			const was = before.current.get(id);
			before.current.set(id, at);
			if (!was || !at.w || !at.h || (was.x === at.x && was.y === at.y && was.w === at.w && was.h === at.h)) return;
			const transformOrigin = '0 0';
			animate(el, [{ transformOrigin, transform: `translate(${was.x - at.x}px, ${was.y - at.y}px) scale(${was.w / at.w}, ${was.h / at.h})` }, { transformOrigin, transform: 'none' }]);
		});
	});

	return (
		<div ref={ref} dir="ltr" className="relative w-full" style={{ aspectRatio: `${WIDTH} / ${height}` }}>
			{chunk.map((p, i) => {
				const box = boxes[i];
				return (
					<PickTile
						key={p.id}
						item={p}
						index={offset + i}
						onRemove={onRemove}
						onMove={onMove}
						onEdit={onEdit}
						onShape={(ratio) => {
							if (shapes.get(p.file) === ratio) return;
							shapes.set(p.file, ratio);
							loaded((n) => n + 1);
						}}
						style={{
							left: `${(box.x / WIDTH) * 100}%`,
							top: `${(box.y / height) * 100}%`,
							width: `${(box.w / WIDTH) * 100}%`,
							height: `${(box.h / height) * 100}%`,
							borderRadius: joined ? boxRadius(box, WIDTH, height, 10, 4) : 10,
						}}
					/>
				);
			})}
		</div>
	);
}

type PickTileProps = Pick<GridsProps, 'onRemove' | 'onMove' | 'onEdit'> & { item: Picked; index: number; style: CSSProperties; onShape: (ratio: number) => void };

const CORNER = 'flex h-7 w-7 items-center justify-center rounded-full bg-overlay/70 text-overlay-foreground outline-none hover:bg-overlay focus-visible:ring-2 focus-visible:ring-ring';

function PickTile({ item, index, style, onShape, onRemove, onMove, onEdit }: PickTileProps) {
	const { t } = useTranslation();
	const url = useUrl(item.file, true);
	const video = item.file.type.startsWith('video/');
	const name = item.file.name;
	const drag = useRef<{ x: number; y: number } | null>(null);
	const root = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (root.current) fromDrop(root.current, index);
		// Once, as the tile appears.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	const end = () => {
		drag.current = null;
	};

	return (
		<div ref={root} data-pick={item.id} data-index={index} className="group absolute touch-none overflow-hidden bg-secondary" style={style}>
			<div
				tabIndex={0}
				role="group"
				aria-label={name}
				className="h-full w-full cursor-grab outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
				onPointerDown={(e) => {
					drag.current = { x: e.clientX, y: e.clientY };
					e.currentTarget.setPointerCapture?.(e.pointerId);
				}}
				onPointerMove={(e) => {
					const start = drag.current;
					if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
					const over = document
						.elementsFromPoint(e.clientX, e.clientY)
						.map((el) => el.closest<HTMLElement>('[data-index]'))
						.find((el) => el && el.dataset.pick !== item.id);
					if (!over) return;
					drag.current = { x: e.clientX, y: e.clientY };
					onMove(item.id, Number(over.dataset.index));
				}}
				onPointerUp={end}
				onPointerCancel={end}
				onKeyDown={(e) => {
					if (!e.altKey) return;
					// The grid keeps its left-to-right order of rows in both directions.
					const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
					if (!step) return;
					e.preventDefault();
					onMove(item.id, index + step);
				}}
			>
				{url &&
					(video ? (
						<video
							src={`${url}#t=0.1`}
							preload="metadata"
							muted
							playsInline
							className="pointer-events-none h-full w-full object-cover"
							onLoadedMetadata={(e) => e.currentTarget.videoHeight && onShape(e.currentTarget.videoWidth / e.currentTarget.videoHeight)}
						/>
					) : (
						<img
							src={url}
							alt=""
							draggable={false}
							className="h-full w-full object-cover"
							onLoad={(e) => e.currentTarget.naturalHeight && onShape(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
						/>
					))}
			</div>
			<div className="absolute end-1 top-1 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
				{!video && item.file.type !== 'image/gif' && (
					<button type="button" className={CORNER} aria-label={t('albums.edit', { name })} title={t('albums.edit', { name })} onClick={() => onEdit(item)}>
						<IconEdit size={14} />
					</button>
				)}
				<button type="button" className={CORNER} aria-label={t('albums.remove', { name })} title={t('albums.remove', { name })} onClick={() => onRemove(item.id)}>
					<IconClose size={14} />
				</button>
			</div>
		</div>
	);
}

function FileRow({ item, index, onRemove }: { item: Picked; index: number; onRemove: (id: string) => void }) {
	const { t } = useTranslation();
	const picture = item.file.type.startsWith('image/');
	const url = useUrl(item.file, picture);
	const name = item.file.name;
	const row = useRef<HTMLLIElement>(null);
	useLayoutEffect(() => {
		if (row.current) fromDrop(row.current, index);
		// Once, as the row appears.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	return (
		<li ref={row} data-pick={item.id} className="flex min-w-0 items-center gap-3">
			<TypeSquare name={name} mime={item.file.type}>
				{picture && url ? <img src={url} alt="" className="h-full w-full object-cover" /> : undefined}
			</TypeSquare>
			<span className="min-w-0 flex-1">
				<bdi dir="auto" className="block truncate text-sm font-semibold leading-5">
					{name}
				</bdi>
				<span className="block text-xs leading-[17px] opacity-70">
					<bdi dir="ltr">{formatBytes(item.file.size)}</bdi>
				</span>
			</span>
			<IconButton label={t('albums.remove', { name })} onClick={() => onRemove(item.id)} className="h-8 w-8 shrink-0">
				<IconClose size={16} />
			</IconButton>
		</li>
	);
}
