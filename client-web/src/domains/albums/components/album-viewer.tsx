import { useRef, useState } from 'react';
import { IconDownload, IconForward, IconLoader, IconTrash } from '@cove-suite/icons';
import { IconButton } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { CustomVideoPlayer } from '@/components/Chat/File/CustomVideoPlayer';
import { ConfirmModal } from '@/components/ConfirmModal';
import { MediaViewer } from '@/components/media-viewer';
import { loadFileBytes, saveFileBytes } from '@/domains/files/utils/file-bytes';
import { formatBytes } from '@/domains/uploads/utils/upload-format';
import type { Message } from '@/types/api';
import { logger } from '@/utils/logger';
import { wsDeleteMessage } from '@/ws';

import { useMedia } from '../hooks';
import { fileBody } from '../utils/group';

const SWIPE = 48;

interface AlbumViewerProps {
	/** The files of the message in sending order. */
	messages: (Message & { text?: string })[];
	index: number;
	onIndex: (index: number) => void;
	onClose: () => void;
	onForward?: (msg: Message & { text?: string }) => void;
	canDelete: boolean;
}

/** The pictures of one message, one at a time: arrows or a swipe move between them; each can be saved, forwarded or deleted. */
export function AlbumViewer({ messages, index, onIndex, onClose, onForward, canDelete }: AlbumViewerProps) {
	const { t } = useTranslation();
	const msg = messages[index];
	const body = fileBody(msg.text);
	const media = useMedia(msg, body, true);
	const [confirm, setConfirm] = useState(false);
	const from = useRef<number | null>(null);
	const prev = index > 0 ? () => onIndex(index - 1) : undefined;
	const next = index < messages.length - 1 ? () => onIndex(index + 1) : undefined;

	const save = async () => {
		if (!body) return;
		try {
			await saveFileBytes(body.name, body, await loadFileBytes(msg.channel_id, body, false));
		} catch (err) {
			logger.error('Download error', { error: String(err) });
		}
	};

	return (
		<>
			<MediaViewer
				open
				onOpenChange={(open) => !open && onClose()}
				title={body?.name || t('chat.media.preview')}
				subtitle={body ? formatBytes(body.size) : undefined}
				onPrev={prev}
				onNext={next}
				position={{ index, total: messages.length, onSelect: onIndex }}
				actions={
					<>
						<IconButton label={t('albums.save')} tone="overlay" size="md" onClick={() => void save()}>
							<IconDownload size={18} />
						</IconButton>
						{onForward && (
							<IconButton
								label={t('albums.forward')}
								tone="overlay"
								size="md"
								onClick={() => {
									onClose();
									// On its own, not with the rest of the message.
									onForward({ ...msg, group_id: undefined, group_pos: undefined, group_size: undefined });
								}}
							>
								<IconForward size={18} className="rtl:-scale-x-100" />
							</IconButton>
						)}
						{canDelete && (
							<IconButton label={t('albums.delete')} tone="overlay" size="md" onClick={() => setConfirm(true)}>
								<IconTrash size={18} />
							</IconButton>
						)}
					</>
				}
			>
				<div
					className="flex touch-pan-y items-center justify-center"
					onPointerDown={(e) => {
						from.current = e.clientX;
					}}
					onPointerUp={(e) => {
						const dx = from.current === null ? 0 : e.clientX - from.current;
						from.current = null;
						if (Math.abs(dx) < SWIPE) return;
						// Towards the start of the line is the next one.
						const forward = (dx < 0) !== (document.documentElement.dir === 'rtl');
						(forward ? next : prev)?.();
					}}
				>
					{!media.full ? (
						<IconLoader size={48} className="animate-spin text-link" />
					) : body?.mime.startsWith('video/') ? (
						<div className="flex max-h-[75vh] w-full max-w-4xl items-center justify-center">
							<CustomVideoPlayer key={media.full} src={media.full} autoPlay poster={media.thumb || undefined} />
						</div>
					) : (
						<img src={media.full} alt={body?.name || t('chat.media.image_alt')} draggable={false} className="max-h-[85vh] max-w-[92vw] select-none object-contain" />
					)}
				</div>
			</MediaViewer>
			<ConfirmModal
				isOpen={confirm}
				onClose={() => setConfirm(false)}
				onConfirm={() => {
					wsDeleteMessage(msg.channel_id, msg.id);
					setConfirm(false);
				}}
				title={t('albums.delete')}
				message={t('albums.delete_one')}
				confirmText={t('albums.delete')}
				variant="danger"
			/>
		</>
	);
}
