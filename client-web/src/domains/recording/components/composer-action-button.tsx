import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCalendarClock, IconLoader, IconMic, IconSend, IconVideo } from '@cove-suite/icons';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@cove-suite/ui';
import { useLongPress } from '@/hooks/use-long-press';
import { animate } from '@/lib/motion/animate';
import { composerButtonClass } from '@/components/composer-button';
import { cn } from '@/lib/utils';
import { loadRecordMode, saveRecordMode, toggleRecordMode, type RecordMode } from '../utils/record-mode';

interface ComposerActionButtonProps {
	/** The chat the button belongs to: showing another chat's state does not move. */
	scope?: string;
	/** Text or attachments are waiting: the button becomes "send". */
	hasContent: boolean;
	sending?: boolean;
	disabled?: boolean;
	size: number;
	onSend: () => void;
	onRecordVoice: () => void;
	onRecordVideo: () => void;
	/** Label for the send state (chat and Whisper word it differently). */
	sendLabel: string;
	/**
	 * Offers "Schedule message" in a menu on the send button (right-click, long press, ContextMenu key). Leave out where
	 * scheduling is not possible (attachments, other servers, Whisper).
	 */
	onSchedule?: () => void;
	scheduleLabel?: string;
	/** Slow mode: how long until the next message may be sent (e.g. "0:12"); the send button is disabled and shows it. */
	waitLabel?: string;
}

/** How long the button must be held to switch voice / video. */
const HOLD_MS = 450;

const buttonClass = cn(composerButtonClass, 'select-none [-webkit-touch-callout:none] [touch-action:manipulation]');

// `scale`, not `transform`: the send arrow is mirrored with a transform in right-to-left layouts.
const HIDDEN: Keyframe = { opacity: 0, scale: '.5', filter: 'blur(2px)' };
const SHOWN: Keyframe = { opacity: 1, scale: '1', filter: 'blur(0px)' };

/** Swaps the icons when what the button does changes while it is on screen. */
function useSwap(kind: string, scope: string | undefined) {
	const box = useRef<HTMLSpanElement>(null);
	const last = useRef<{ kind: string; scope?: string; icon: Element } | null>(null);
	useLayoutEffect(() => {
		const icon = box.current?.querySelector('button > :last-child');
		if (!box.current || !icon) return;
		const was = last.current;
		last.current = { kind, scope, icon };
		if (!was || was.kind === kind || was.scope !== scope) return;
		animate(icon, [HIDDEN, SHOWN], 220);
		const ghost = document.createElement('span');
		ghost.setAttribute('aria-hidden', 'true');
		ghost.className = `pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 ${was.kind === 'send' ? 'text-link' : 'text-muted-foreground'}`;
		ghost.append(was.icon.cloneNode(true));
		box.current.append(ghost);
		animate(ghost, [SHOWN, HIDDEN], 160, 'ease-in-out');
		setTimeout(() => ghost.remove(), 230);
	});
	return box;
}

/**
 * The composer's single action button, like the Android client: with nothing to send it records
 * (tap = start; press and hold flips the icon between microphone and camera, and the choice is
 * remembered), and once something is typed or attached it becomes the send button. One button
 * instead of three keeps the composer from overflowing on phones.
 */
export function ComposerActionButton({
	scope,
	hasContent,
	sending = false,
	disabled = false,
	size,
	onSend,
	onRecordVoice,
	onRecordVideo,
	sendLabel,
	onSchedule,
	scheduleLabel,
	waitLabel,
}: ComposerActionButtonProps) {
	const { t } = useTranslation();
	const [mode, setMode] = useState<RecordMode>(loadRecordMode);

	const flipMode = useCallback(() => {
		setMode((current) => {
			const next = toggleRecordMode(current);
			saveRecordMode(next);
			return next;
		});
		// Light haptic tick where supported (Android browsers); a no-op elsewhere.
		navigator.vibrate?.(12);
	}, []);
	const [pressing, setPressing] = useState(false);
	const longPress = useLongPress(flipMode, { delay: HOLD_MS });
	const release = () => setPressing(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const sendLongPress = useLongPress(() => setMenuOpen(true), { delay: HOLD_MS });

	const isVideo = mode === 'video';
	const kind = sending ? 'sending' : hasContent ? (waitLabel ? 'wait' : 'send') : mode;
	const box = useSwap(kind, scope);
	const framed = (button: ReactNode) => (
		<span ref={box} className="relative flex">
			{button}
		</span>
	);

	if (hasContent || sending) {
		const hasMenu = Boolean(onSchedule) && !sending;
		const sendButton = (
			<button
				type="button"
				onClick={onSend}
				disabled={disabled || sending || Boolean(waitLabel)}
				className={cn(
					buttonClass,
					'text-link hover:text-link active:text-link',
					waitLabel && 'w-auto min-w-8 px-2 text-xs font-medium tabular-nums text-muted-foreground',
				)}
				title={sendLabel}
				aria-label={sendLabel}
				aria-haspopup={hasMenu ? 'menu' : undefined}
				{...(hasMenu
					? {
							...sendLongPress,
							onContextMenu: (e: ReactMouseEvent) => {
								e.preventDefault();
								setMenuOpen(true);
							},
						}
					: {})}
			>
				{sending ? (
					<IconLoader size={size} className="animate-spin text-link" />
				) : waitLabel ? (
					<span data-testid="send-wait">{waitLabel}</span>
				) : (
					<IconSend size={size} className="rtl:-scale-x-100" />
				)}
			</button>
		);
		if (!hasMenu) return framed(sendButton);
		return framed(
			// The menu is only opened by the handlers above (right-click, long press, ContextMenu key); a plain click still sends.
			<DropdownMenu open={menuOpen} onOpenChange={(o) => !o && setMenuOpen(false)} modal={false}>
				<DropdownMenuTrigger asChild>{sendButton}</DropdownMenuTrigger>
				<DropdownMenuContent align="end" side="top" onCloseAutoFocus={(e) => e.preventDefault()}>
					<DropdownMenuItem onSelect={onSchedule}>
						<IconCalendarClock />
						{scheduleLabel}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);
	}

	const label = isVideo ? t('composer.record_video') : t('chat.record_voice');
	const Icon = isVideo ? IconVideo : IconMic;

	return framed(
		<button
			type="button"
			{...longPress}
			onPointerDown={(e) => {
				longPress.onPointerDown(e);
				setPressing(true);
			}}
			onPointerUp={() => {
				longPress.onPointerUp();
				release();
			}}
			onPointerLeave={() => {
				longPress.onPointerLeave();
				release();
			}}
			onPointerCancel={() => {
				longPress.onPointerCancel();
				release();
			}}
			onClick={isVideo ? onRecordVideo : onRecordVoice}
			disabled={disabled}
			className={buttonClass}
			title={`${label} - ${t('composer.record_hold_hint')}`}
			aria-label={label}
		>
			{/* Subtle hint that a long press does something: a ring that fills while holding... */}
			{pressing && (
				<svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 32 32" aria-hidden="true">
					<circle
						cx="16"
						cy="16"
						r="14"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeDasharray="88"
						className="text-link/70 hold-ring"
						style={{ animationDuration: `${HOLD_MS}ms` }}
					/>
				</svg>
			)}
			<Icon key={mode} size={size} />
		</button>,
	);
}
