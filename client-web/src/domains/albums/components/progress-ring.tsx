import { useCallback, useEffect, useState } from 'react';
import { IconRotateCw } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { animate } from '@/lib/motion/animate';
import { cn } from '@/lib/utils';

import { useOutbox } from '../store/outbox.store';

const CIRCLE = 88;

/** The upload of one file: a ring that fills and then leaves, or the button that tries again. */
export function ProgressRing({ itemId, name, failed, busy, onRetry, small }: { itemId: string; name: string; failed: boolean; busy: boolean; onRetry: () => void; small?: boolean }) {
	const { t } = useTranslation();
	const percent = useOutbox((s) => s.progress[itemId] ?? 0);
	// The ring stays for the moment it takes to leave once the file has gone.
	const [gone, setGone] = useState(!busy);
	if (busy && gone) setGone(false);
	useEffect(() => {
		if (busy || failed) return;
		const timer = setTimeout(() => setGone(true), 200);
		return () => clearTimeout(timer);
	}, [busy, failed]);
	// Files that are gone in a moment never show a ring.
	const appear = useCallback((el: HTMLElement | null) => {
		if (el) animate(el, [{ opacity: 0 }, { opacity: 1 }], 160, 'ease-out', 200);
	}, []);

	if (failed) {
		return (
			<button
				type="button"
				data-no-swipe
				onClick={(e) => {
					e.stopPropagation();
					onRetry();
				}}
				aria-label={`${t('albums.failed', { name })}. ${t('albums.retry')}`}
				title={t('albums.retry')}
				className={cn(small && 'scale-[.8]', 'absolute z-20 flex h-10 w-10 items-center justify-center rounded-full bg-destructive text-destructive-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring')}
				style={{ left: 'calc(50% - 20px)', top: 'calc(50% - 20px)' }}
			>
				<IconRotateCw size={18} />
			</button>
		);
	}
	if (gone) return null;
	return (
		<span
			ref={appear}
			role="progressbar"
			aria-label={t('albums.sending', { name })}
			aria-valuenow={percent}
			aria-valuemin={0}
			aria-valuemax={100}
			className={cn('pointer-events-none z-10 transition-[opacity,transform] duration-[180ms] motion-reduce:transform-none', !busy && 'scale-75 opacity-0')}
			style={{ position: 'absolute', left: 'calc(50% - 20px)', top: 'calc(50% - 20px)', width: 40, height: 40 }}
		>
			<svg aria-hidden="true" width="40" height="40" viewBox="0 0 40 40" className={cn('block', small && 'scale-[.8]')}>
				<circle cx="20" cy="20" r="19" className="fill-overlay/60" />
				<circle
					cx="20"
					cy="20"
					r="14"
					fill="none"
					className="stroke-overlay-foreground transition-[stroke-dashoffset] duration-200 ease-linear"
					strokeWidth="2.5"
					strokeLinecap="round"
					strokeDasharray={CIRCLE}
					strokeDashoffset={CIRCLE * (1 - Math.max(0.04, percent / 100))}
					transform="rotate(-90 20 20)"
				/>
			</svg>
		</span>
	);
}
