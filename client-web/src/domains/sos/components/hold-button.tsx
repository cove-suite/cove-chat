import { useTranslation } from 'react-i18next';

import { IconLifeBuoy } from '@/components/icons/cove-extra-icons';
import { cn } from '@/lib/utils';
import { useHold } from '../hooks/use-hold';
import { HOLD_MS } from '../utils/sos-core';

const SIZE = 176;
const STROKE = 8;
const R = (SIZE - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

interface HoldButtonProps {
	onComplete: () => void;
	disabled?: boolean;
	ms?: number;
}

/**
 * The round "hold to send" button. A pointer held down for 2 seconds, or Space or Enter held down, fills the ring and
 * sends; letting go early stops and empties it. Nothing is sent by a single tap or click.
 */
export function HoldButton({ onComplete, disabled, ms = HOLD_MS }: HoldButtonProps) {
	const { t } = useTranslation();
	const { progress, holding, begin, end } = useHold(onComplete, ms);
	const start = () => {
		if (!disabled) begin();
	};
	return (
		<div className="relative mx-auto flex shrink-0 items-center justify-center" style={{ width: SIZE, height: SIZE }}>
			<svg width={SIZE} height={SIZE} className="pointer-events-none absolute inset-0 -rotate-90" aria-hidden>
				<circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-muted" />
				<circle
					cx={SIZE / 2}
					cy={SIZE / 2}
					r={R}
					fill="none"
					strokeWidth={STROKE}
					strokeLinecap="round"
					className="stroke-destructive"
					strokeDasharray={CIRC}
					strokeDashoffset={CIRC * (1 - progress)}
				/>
			</svg>
			<button
				type="button"
				data-testid="sos-hold"
				disabled={disabled}
				aria-label={t('sos.send.hold_label')}
				className={cn(
					'relative flex h-[136px] w-[136px] touch-none select-none flex-col items-center justify-center gap-1.5 rounded-full bg-destructive text-[15px] font-bold text-destructive-foreground outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-60',
					holding && 'scale-95',
				)}
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture?.(e.pointerId);
					start();
				}}
				onPointerUp={end}
				onPointerCancel={end}
				onLostPointerCapture={end}
				onContextMenu={(e) => e.preventDefault()}
				onKeyDown={(e) => {
					if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
						e.preventDefault();
						start();
					}
				}}
				onKeyUp={(e) => {
					if (e.key === ' ' || e.key === 'Enter') end();
				}}
				onBlur={end}
			>
				<IconLifeBuoy size={26} />
				<span>{holding ? t('sos.send.keep_holding') : t('sos.send.hold')}</span>
			</button>
		</div>
	);
}
