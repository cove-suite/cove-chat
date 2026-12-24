import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconClose, IconFileText, IconSmile } from '@cove-suite/icons';

import { AttachMenu } from '@/components/attach-menu';
import { FormatBar } from '@/components/format-toolbar-lazy';
import { composerButtonClass, composerButtonOpenClass, COMPOSER_ICON_SIZE } from '@/components/composer-button';
import { ComposerEmojiPanel } from '@/domains/messages/components/composer-emoji-panel';
import { insertAtSelection } from '@/domains/emoji/utils/insert-text';
import { RichInput, type ComposerInputHandle } from '@/domains/emoji/components/rich-input';
import { ComposerActionButton } from '@/domains/recording/components/composer-action-button';
import VoiceRecorder from '@/domains/recording/components/voice-recorder';
import { useFilePicker } from '@/hooks/use-file-picker';
import { useWhisperStore } from '@/store/whisperStore';
import { decodeAudioBlob, extractWaveformPeaks } from '@/utils/audio';
import { logger } from '@/utils/logger';
import { cn } from '@/lib/utils';

// The camera recorder (media capture, encoding) loads when someone opens it.
const VideoMessageRecorderModal = React.lazy(() =>
	import('@/domains/recording/components/video-message-recorder-modal').then((m) => ({ default: m.VideoMessageRecorderModal })),
);

interface WhisperComposerProps {
	channelId: string;
	peerUsername: string;
	/** Whisper video messages are capped lower than normal ones. */
	isMobile: boolean;
	/** The session ended or was burned: nothing can be sent. */
	isClosed: boolean;
	/** False until the key exchange finished. */
	hasSessionKey: boolean;
	/** Files dropped onto the chat area, queued by the parent. */
	queuedFiles: File[];
	onQueueFiles: (files: File[]) => void;
	onRemoveQueued: (index: number) => void;
	onFilesSent: () => void;
}

/** Whisper video messages are limited to 15 MB (everything stays in memory/IndexedDB on both devices). */
const MAX_WHISPER_VIDEO_BYTES = 15 * 1024 * 1024;

/** Dashed "incognito" composer for Whisper sessions: text, attachments, voice, video, emoji. */
export const WhisperComposer = ({
	channelId,
	peerUsername,
	isClosed,
	hasSessionKey,
	queuedFiles,
	onQueueFiles,
	onRemoveQueued,
	onFilesSent,
}: WhisperComposerProps) => {
	const { t } = useTranslation();
	const { sendMessage, sendFile, sendVoiceMessage, sendVideoMessage } = useWhisperStore();

	const [inputText, setInputText] = useState('');
	const [isSending, setIsSending] = useState(false);
	const [showEmoji, setShowEmoji] = useState(false);
	const [showVideoRecorder, setShowVideoRecorder] = useState(false);
	const textareaRef = useRef<ComposerInputHandle>(null);
	const emojiButtonRef = useRef<HTMLButtonElement>(null);

	const filePicker = useFilePicker((files) => onQueueFiles(files));
	const disabled = isClosed || !hasSessionKey;
	const hasContent = inputText.trim() !== '' || queuedFiles.length > 0;
	const canSend = hasContent && !disabled && !isSending;

	const handleSend = async () => {
		const trimmed = inputText.trim();
		if (!canSend) return;

		setIsSending(true);
		try {
			if (queuedFiles.length > 0) {
				for (const file of queuedFiles) await sendFile(file);
				onFilesSent();
			}
			if (trimmed) {
				await sendMessage(trimmed);
				setInputText('');
			}
		} finally {
			setIsSending(false);
		}
	};

	const sendVoice = async (voiceFile: File, duration?: number) => {
		if (disabled) return;
		try {
			let waveform: number[] | undefined;
			try {
				waveform = extractWaveformPeaks(await decodeAudioBlob(voiceFile), 32);
			} catch (e) {
				logger.warn('Failed to extract waveform', { error: String(e) });
			}
			await sendVoiceMessage(voiceFile, duration, waveform);
		} catch (err) {
			logger.error('Failed to send whisper voice message', { error: String(err) });
		}
	};

	const sendVideo = async (videoFile: File, durationSeconds?: number) => {
		if (disabled) return;
		if (videoFile.size > MAX_WHISPER_VIDEO_BYTES) {
			toast.error(t('errors.video_too_large', { size: 15 }));
			return;
		}
		try {
			await sendVideoMessage(videoFile, durationSeconds ? Math.round(durationSeconds) : undefined);
		} catch (err) {
			logger.error('Failed to send whisper video message', { error: String(err) });
		}
	};

	const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			handleSend();
		}
	};

	return (
		<div className="relative z-10 shrink-0 px-2 pb-[max(1rem,env(safe-area-inset-bottom))] pt-0 sm:px-4">
			<div className="relative flex flex-col overflow-hidden min-h-[38px] justify-center rounded-[19px] border border-dashed border-border/90 bg-secondary/70 text-flat transition-colors focus-within:border-foreground/50 focus-within:ring-0">
				{queuedFiles.length > 0 && (
					<div className="flex gap-3 overflow-x-auto border-b border-dashed border-border/80 p-3">
						{queuedFiles.map((f, idx) => (
							<QueuedFilePreview key={idx} file={f} onRemove={() => onRemoveQueued(idx)} />
						))}
					</div>
				)}

				<div className="flex items-end gap-1 px-0.5">
					<div className="flex h-9 shrink-0 items-center">
						<AttachMenu disabled={disabled} onPick={filePicker.open} />
					</div>
					<input {...filePicker.inputProps} />

					<RichInput
						ref={textareaRef}
						data-chat-input
						className="max-h-[140px] min-h-[36px] min-w-0 flex-1 bg-transparent px-1 py-[6px] text-[15px] leading-6 text-foreground"
						placeholder={
							isClosed ? t('whisper.chat.session_ended') : t('composer.message_to', { target: peerUsername })
						}
						aria-label={t('composer.message_to', { target: peerUsername })}
						value={inputText}
						disabled={disabled}
						onValueChange={(value) => setInputText(value)}
						onKeyDown={handleKeyDown}
					/>

					<div className="flex h-9 shrink-0 items-center gap-1">
						<button
								type="button"
								disabled={disabled}
								data-emoji-toggle
								ref={emojiButtonRef}
								aria-pressed={showEmoji}
								onMouseDown={(e) => e.preventDefault()}
								onClick={(e) => {
									e.stopPropagation();
									setShowEmoji((v) => !v);
								}}
								className={cn(composerButtonClass, showEmoji && composerButtonOpenClass)}
								title={t('composer.add_emoji')}
								aria-label={t('composer.add_emoji')}
							>
								<IconSmile size={COMPOSER_ICON_SIZE} />
							</button>
							<VoiceRecorder
								channelId={channelId}
								onFile={(file) => onQueueFiles([file])}
								onSendVoice={sendVoice}
								size={COMPOSER_ICON_SIZE}
								renderIdle={(start) => (
									<ComposerActionButton
										scope={channelId}
										hasContent={hasContent}
										sending={isSending}
										disabled={disabled}
										size={COMPOSER_ICON_SIZE}
										onSend={handleSend}
										onRecordVoice={start}
										onRecordVideo={() => setShowVideoRecorder(true)}
										sendLabel={t('whisper.chat.send')}
									/>
								)}
							/>
					</div>
				</div>
			</div>

			<FormatBar inputRef={textareaRef} value={inputText} onChange={setInputText} />

			{showEmoji && (
				<ComposerEmojiPanel
					open
					anchor={emojiButtonRef}
					// Whisper chats carry plain text only: no stickers.
					stickersEnabled={false}
					onEmoji={(text, info) => {
						const ta = textareaRef.current;
						const next = insertAtSelection(inputText, ta?.selectionStart, ta?.selectionEnd, text);
						setInputText(next.text);
						if (!ta) return;
						requestAnimationFrame(() => {
							if (!info.keyboard) ta.focus();
							ta.setSelectionRange(next.caret, next.caret);
						});
					}}
					onSticker={() => {}}
					onClose={() => setShowEmoji(false)}
				/>
			)}

			{showVideoRecorder && (
				<React.Suspense fallback={null}>
					<VideoMessageRecorderModal open={showVideoRecorder} onClose={() => setShowVideoRecorder(false)} onSend={sendVideo} />
				</React.Suspense>
			)}
		</div>
	);
};

/** Thumbnail (images) or icon (other files) for a file waiting to be sent. */
const QueuedFilePreview = ({ file, onRemove }: { file: File; onRemove: () => void }) => {
	const { t } = useTranslation();
	const isImage = file.type.startsWith('image/');
	const [previewUrl] = useState(() => (isImage ? URL.createObjectURL(file) : null));

	return (
		<div className="group relative flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-md bg-accent/30 p-2">
			<button
				type="button"
				onClick={onRemove}
				className="absolute -end-1 -top-1 z-20 cursor-pointer rounded-full bg-destructive p-0.5 text-destructive-foreground opacity-0 transition-opacity group-hover:opacity-100"
				title={t('whisper.chat.remove_attachment')}
				aria-label={t('whisper.chat.remove_attachment')}
			>
				<IconClose size={14} />
			</button>
			{previewUrl ? (
				<img src={previewUrl} alt={t('composer.preview_alt')} className="h-full w-full rounded object-cover" />
			) : (
				<div className="flex flex-col items-center gap-1">
					<IconFileText size={28} className="text-muted-foreground" />
					<span className="w-20 truncate text-center text-[10px] text-muted-foreground">{file.name}</span>
				</div>
			)}
		</div>
	);
};
